-- 0142: a successful authenticator (TOTP) sign-in writes the same admin.signed_in audit row the
-- emailed code writes, so سجل العمليات shows every way an admin got in.
--
-- Where it is written: the panel's verify action (mfaVerifyAction) calls
-- public.admin_record_totp_signin() once the code was accepted. The call travels on the request
-- that carries the new aal2 token, and the function refuses unless the token's own claim is aal2
-- (assert_admin_aal2). A wrong or expired code leaves the session at aal1, so a failed verify
-- writes nothing.
--
-- Idempotent per auth session: admin_signin_marks holds one row per session, so a repeated call
-- (double submit, reload, two tabs) cannot write a second sign-in row for the same session.
--
-- The audit row keeps the shape the email_code rows already use: action admin.signed_in,
-- target_type admin, target_id = the admin's user id, details {"method":"totp"}.

create table if not exists public.admin_signin_marks (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  method text not null check (method in ('totp')),
  created_at timestamptz not null default now()
);
alter table public.admin_signin_marks enable row level security;
-- no policies: no API role reads or writes this table; only the definer function below touches it
revoke all on public.admin_signin_marks from public, anon, authenticated;

create or replace function public.admin_record_totp_signin() returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_sid uuid := public.admin_session_id();
  v_inserted boolean;
begin
  perform public.assert_admin_aal2();  -- session + admin checks; an enrolled admin at aal1 is refused here
  -- Only a token that actually reached aal2 is an authenticator sign-in. With the switch off
  -- (break-glass) an emailed code can pass assert_admin_aal2 while the token stays aal1; that is
  -- the email row's job, not this one, so nothing is written.
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    return 'not_totp';
  end if;
  insert into public.admin_signin_marks (session_id, user_id, method)
    values (v_sid, auth.uid(), 'totp')
    on conflict (session_id) do nothing;
  v_inserted := found;
  if not v_inserted then
    return 'already';
  end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
    values ('admin.signed_in', auth.uid(), 'admin', auth.uid()::text, '{"method":"totp"}'::jsonb);
  return 'ok';
end $$;
revoke all on function public.admin_record_totp_signin() from public, anon;
grant execute on function public.admin_record_totp_signin() to authenticated;

-- sanitizer: admin.signed_in accepts method totp as well as email_code. Everything else is the
-- live definition carried forward unchanged (0124), including the target shapes and the keys.
create or replace function public.audit_log_sanitize() returns trigger
language plpgsql set search_path = public, pg_temp as $$

declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'admin.signed_in', 'settings.updated', 'seller.status_changed', 'audit.purged', 'help_ticket.deleted', 'help.staff_reply', 'help.admin_reply', 'help.admin_note', 'help.ticket_status', 'payment.exception_reviewed', 'google.rotation_failed', 'order.paid_cancelled', 'order.payment_transition', 'order.refund_state', 'order.replacement_created', 'order.deleted', 'order.edited', 'seller_plan.activated', 'seller_plan.revoked', 'auth.signin') then
    raise exception 'audit_action_not_allowed';
  end if;
  -- round 4: an empty object is rejected too (the key loop below would otherwise check nothing)
  if new.details is null or jsonb_typeof(new.details) <> 'object' or new.details = '{}'::jsonb then
    raise exception 'audit_details_rejected';
  end if;

  -- target shape
  if new.action in ('admin.bootstrap', 'admin.signed_in') then
    ok := new.target_type is not distinct from 'admin' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'settings.updated' then
    ok := new.target_type is not distinct from 'platform_settings' and new.target_id is not distinct from 'platform';
  elsif new.action = 'seller.status_changed' then
    ok := new.target_type is not distinct from 'seller' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'help_ticket.deleted' then
    ok := new.target_type is not distinct from 'help_tickets' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'help.staff_reply' then
    ok := new.target_type is not distinct from 'help_ticket' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'payment.exception_reviewed' then
    ok := new.target_type is not distinct from 'order_payment' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'google.rotation_failed' then
    ok := new.target_type is not distinct from 'user' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action in ('help.admin_reply', 'help.admin_note', 'help.ticket_status') then
    ok := new.target_type is not distinct from 'help_ticket' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action in ('order.paid_cancelled', 'order.payment_transition', 'order.refund_state', 'order.replacement_created', 'order.deleted', 'order.edited') then
    ok := new.target_type is not distinct from 'order' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'auth.signin' then
    ok := new.target_type is not distinct from 'auth' and new.target_id is null;
  elsif new.action in ('seller_plan.activated', 'seller_plan.revoked') then
    ok := new.target_type is not distinct from 'sellers' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  else
    ok := new.target_type is not distinct from 'audit_log' and new.target_id is null;
  end if;
  if not coalesce(ok, false) then raise exception 'audit_target_rejected'; end if;

  for k, v in select key, value from jsonb_each(new.details) loop
    ok := case
      when new.action = 'admin.bootstrap' and k = 'method' then v = '"bootstrap_token"'::jsonb
      when new.action = 'admin.signed_in' and k = 'method' then v in ('"email_code"'::jsonb, '"totp"'::jsonb)
      when new.action = 'settings.updated' and k = 'freePlanMonthlyOrders' then
        jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,5}$'
        and v::text::integer between public.free_plan_limit_min() and public.free_plan_limit_max()
      when new.action = 'settings.updated' and k = 'maintenanceMode' then jsonb_typeof(v) = 'boolean'
      when new.action = 'seller.status_changed' and k = 'status' then v in ('"active"'::jsonb, '"suspended"'::jsonb)
      when new.action = 'audit.purged' and k = 'removed' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,15}$'
      when new.action = 'help_ticket.deleted' and k = 'name' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= 80
      when new.action = 'help_ticket.deleted' and k = 'messages' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,10}$'
      when new.action = 'help_ticket.deleted' and k = 'final' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 1 and 200
      when new.action = 'help.staff_reply' and k = 'label' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 2 and 60
      when new.action = 'help.admin_reply' and k = 'author' then v in ('"admin"'::jsonb, '"assistant"'::jsonb)
      when new.action = 'help.admin_note' and k = 'length' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,4}$'
      when new.action = 'help.ticket_status' and k = 'status' then v in ('"waiting_support"'::jsonb, '"answered"'::jsonb, '"closed"'::jsonb)
      when new.action = 'payment.exception_reviewed' and k = 'state' then v in ('"refund_requested"'::jsonb, '"refunded"'::jsonb, '"kept"'::jsonb)
      when new.action = 'google.rotation_failed' and k = 'reason' then v in ('"rotation_failed"'::jsonb, '"cleanup_failed"'::jsonb)
      when new.action = 'order.paid_cancelled' and k = 'from_status' then v::text in ('"new"', '"confirmed"', '"preparing"', '"shipped"', '"delivered"', '"cancelled"', '"returned"')
      when new.action = 'order.paid_cancelled' and k = 'payment_status' then v::text in ('"paid"', '"refunded"')
      when new.action = 'order.paid_cancelled' and k = 'note' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 1 and 200
      when new.action = 'order.payment_transition' and k = 'from_payment' then v::text in ('"unpaid"', '"partial"', '"paid"', '"refunded"')
      when new.action = 'order.payment_transition' and k = 'to_payment' then v::text in ('"unpaid"', '"partial"', '"paid"', '"refunded"')
      when new.action = 'order.refund_state' and k = 'state' then v in ('"completed"'::jsonb, '"failed"'::jsonb)
      when new.action = 'order.replacement_created' and k = 'reason' then v in ('"wrong_order"'::jsonb, '"wrong_tracking"'::jsonb, '"damaged"'::jsonb, '"other"'::jsonb)
      when new.action = 'order.replacement_created' and k = 'original' then jsonb_typeof(v) = 'string' and v #>> '{}' ~ '^[0-9a-f]{8}$'
      when new.action in ('order.deleted', 'order.edited') and k = 'seller' then jsonb_typeof(v) = 'string' and v #>> '{}' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      when new.action = 'order.deleted' and k = 'status' then v::text in ('"new"', '"confirmed"', '"preparing"', '"shipped"', '"delivered"', '"cancelled"', '"returned"')
      when new.action = 'order.deleted' and k = 'total' then jsonb_typeof(v) = 'number'
      when new.action = 'order.edited' and k = 'fields' then jsonb_typeof(v) = 'array' and jsonb_array_length(v) between 1 and 4 and not exists (select 1 from jsonb_array_elements(v) e where e not in ('"customer_name"'::jsonb, '"customer_phone"'::jsonb, '"customer_address"'::jsonb, '"total"'::jsonb))
      when new.action = 'seller_plan.activated' and k = 'monthly_limit' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,6}$' and v::text::integer between 1 and 100000
      when new.action = 'seller_plan.activated' and k = 'expires_at' then (jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= 40) or jsonb_typeof(v) = 'null'
      when new.action = 'seller_plan.revoked' and k = 'revoked' then v = 'true'::jsonb
      when new.action = 'auth.signin' and k = 'outcome' then v in ('"failed"'::jsonb, '"limited"'::jsonb)
      when new.action = 'auth.signin' and k = 'identity_hash' then jsonb_typeof(v) = 'string' and v #>> '{}' ~ '^[0-9a-f]{64}$'
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'audit_details_rejected';
    end if;
  end loop;
  return new;
end 
$$;

insert into public.schema_migrations (version, name) values
  ('0142', 'admin_totp_signin_audit')
on conflict (version) do nothing;
