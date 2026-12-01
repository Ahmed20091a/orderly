-- 0070: payment exceptions. A valid Paymob signature is not proof the money belongs to this order, and three outcomes
-- leave money held with the order unpaid or paid twice: amount_mismatch, duplicate_paid, order_closed. This adds
--  * the Paymob order id and integration id on every payment row, and an order_mismatch outcome when a later callback
--    for the same order names a different Paymob order,
--  * a review state per exception (open, refund_requested, refunded, kept) that only an aal2 admin can change,
--    audited as payment.exception_reviewed (state only, no amounts, no free text),
--  * admin_payment_exceptions(): the reconciliation list (what, how much, which order, which seller).
-- The refund itself is made in the Paymob dashboard (or its refund API); this records the decision and who made it.

alter table public.order_payments
  add column if not exists paymob_order_id text,
  add column if not exists integration_id text,
  add column if not exists review_state text check (review_state in ('open','refund_requested','refunded','kept')),
  add column if not exists reviewed_at timestamptz;
alter table public.order_payments drop constraint if exists order_payments_outcome_check;
alter table public.order_payments add constraint order_payments_outcome_check
  check (outcome in ('paid','amount_mismatch','failed','order_closed','duplicate_paid','order_mismatch'));
create index if not exists order_payments_exceptions_idx on public.order_payments (created_at desc)
  where outcome in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch');

create or replace function public.audit_log_sanitize() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'admin.signed_in', 'settings.updated', 'seller.status_changed', 'audit.purged', 'help_ticket.deleted', 'help.staff_reply', 'help.admin_reply', 'help.admin_note', 'help.ticket_status', 'payment.exception_reviewed') then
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
  elsif new.action in ('help.admin_reply', 'help.admin_note', 'help.ticket_status') then
    ok := new.target_type is not distinct from 'help_ticket' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  else
    ok := new.target_type is not distinct from 'audit_log' and new.target_id is null;
  end if;
  if not coalesce(ok, false) then raise exception 'audit_target_rejected'; end if;

  for k, v in select key, value from jsonb_each(new.details) loop
    ok := case
      when new.action = 'admin.bootstrap' and k = 'method' then v = '"bootstrap_token"'::jsonb
      when new.action = 'admin.signed_in' and k = 'method' then v = '"email_code"'::jsonb
      when new.action = 'settings.updated' and k = 'freePlanMonthlyOrders' then
        jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,5}$'
        and v::text::integer between public.free_plan_limit_min() and public.free_plan_limit_max()
      when new.action = 'settings.updated' and k = 'maintenanceMode' then jsonb_typeof(v) = 'boolean'
      when new.action = 'seller.status_changed' and k = 'status' then v in ('"active"'::jsonb, '"suspended"'::jsonb)
      when new.action = 'audit.purged' and k = 'removed' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,15}$'
      when new.action = 'help_ticket.deleted' and k = 'name' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= 80
      when new.action = 'help_ticket.deleted' and k = 'messages' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,10}$'
      when new.action = 'help.staff_reply' and k = 'label' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 2 and 60
      when new.action = 'help.admin_reply' and k = 'author' then v in ('"admin"'::jsonb, '"assistant"'::jsonb)
      when new.action = 'help.admin_note' and k = 'length' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,4}$'
      when new.action = 'help.ticket_status' and k = 'status' then v in ('"waiting_support"'::jsonb, '"answered"'::jsonb, '"closed"'::jsonb)
      when new.action = 'payment.exception_reviewed' and k = 'state' then v in ('"refund_requested"'::jsonb, '"refunded"'::jsonb, '"kept"'::jsonb)
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'audit_details_rejected';
    end if;
  end loop;
  return new;
end;
$$;

drop function if exists public.record_gateway_payment(uuid, text, text, text, bigint, boolean);
create or replace function public.record_gateway_payment(p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean, p_paymob_order text default null, p_integration text default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  o public.orders%rowtype;
  expected bigint;
  n int;
  v_out text;
  v_ret text;
begin
  if p_ref_prefix is null or p_ref_prefix !~ '^[0-9a-f]{32}$' or p_txn is null or btrim(p_txn) = '' or char_length(p_txn) > 64 then
    return 'invalid';
  end if;
  select count(*) into n from public.orders where seller_id = p_seller and source = 'storefront' and left(public_id, 32) = p_ref_prefix;
  if n <> 1 then return 'unknown_order'; end if;
  select * into o from public.orders where seller_id = p_seller and left(public_id, 32) = p_ref_prefix for update;
  expected := round(o.total * 100)::bigint;
  if exists (select 1 from public.order_payments where gateway = p_gateway and provider_txn = p_txn) then
    return 'duplicate';
  end if;
  if not p_success then
    v_out := 'failed'; v_ret := 'failed';
  elsif p_paymob_order is not null and exists (select 1 from public.order_payments x where x.order_id = o.id and x.paymob_order_id is not null and x.paymob_order_id <> p_paymob_order and x.outcome <> 'order_mismatch') then
    v_out := 'order_mismatch'; v_ret := 'order_mismatch';
  elsif o.review_status = 'rejected' or o.status in ('cancelled', 'returned') then
    v_out := 'order_closed'; v_ret := 'order_closed';
  elsif o.payment_status = 'paid' then
    v_out := 'duplicate_paid'; v_ret := 'already_paid';
  elsif p_amount_cents is distinct from expected then
    v_out := 'amount_mismatch'; v_ret := 'amount_mismatch';
  else
    v_out := 'paid'; v_ret := 'paid';
  end if;
  insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome, paymob_order_id, integration_id, review_state)
  values (o.id, o.seller_id, p_gateway, p_txn, coalesce(p_amount_cents, 0), v_out, left(p_paymob_order, 40), left(p_integration, 40),
          case when v_out in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch') then 'open' end);
  if v_out = 'paid' then
    update public.orders set payment_status = 'paid', payment_method = 'other' where id = o.id;
  end if;
  return v_ret;
end;
$function$;
revoke all on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text) from public, anon, authenticated;
grant execute on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text) to service_role;

create or replace function public.admin_payment_exceptions()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $function$
begin
  perform public.assert_admin_aal2();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'outcome', p.outcome, 'state', p.review_state, 'amount_cents', p.amount_cents,
      'expected_cents', round(o.total * 100)::bigint, 'order_ref', left(o.public_id, 12), 'seller_id', p.seller_id,
      'gateway', p.gateway, 'txn', p.provider_txn, 'paymob_order_id', p.paymob_order_id, 'integration_id', p.integration_id,
      'created_at', p.created_at) order by p.created_at desc)
    from public.order_payments p join public.orders o on o.id = p.order_id
    where p.outcome in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch')), '[]'::jsonb);
end;
$function$;
revoke all on function public.admin_payment_exceptions() from public, anon;
grant execute on function public.admin_payment_exceptions() to authenticated;

create or replace function public.admin_review_payment_exception(p_id uuid, p_state text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_state, '') not in ('refund_requested', 'refunded', 'kept') then raise exception 'invalid_state'; end if;
  update public.order_payments set review_state = p_state, reviewed_at = now()
    where id = p_id and outcome in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch');
  if not found then raise exception 'not_found'; end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('payment.exception_reviewed', auth.uid(), 'order_payment', p_id::text, jsonb_build_object('state', p_state));
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.admin_review_payment_exception(uuid, text) from public, anon;
grant execute on function public.admin_review_payment_exception(uuid, text) to authenticated;
