-- 0077: currency is part of payment trust, and a failed Google rotation leaves an audit trail.
-- 1) Paymob EG charges EGP only: a seller whose store currency is not EGP cannot start a checkout.
-- 2) The callback currency is compared with the seller's stored currency; a mismatch is recorded as
--    currency_mismatch (money held for review, owner alerted) instead of a clean payment.
-- 3) rotationFailed unlinks the identity and clears nothing; it now writes google.rotation_failed to
--    the audit log through an allowlisted, free-text-free entry point.

alter table public.order_payments drop constraint if exists order_payments_outcome_check;
alter table public.order_payments add constraint order_payments_outcome_check
  check (outcome in ('paid', 'amount_mismatch', 'failed', 'order_closed', 'duplicate_paid', 'order_mismatch', 'currency_mismatch'));

create or replace function public.prepare_gateway_checkout(p_public_id text, p_gateway text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders%rowtype;
  g public.seller_gateways%rowtype;
  c text;
begin
  if p_public_id is null or p_public_id !~ '^[0-9a-f]{48}$' then raise exception 'invalid_order'; end if;
  select * into o from public.orders where public_id = p_public_id and source = 'storefront';
  if not found then raise exception 'invalid_order'; end if;
  if o.payment_status <> 'paid' and o.status in ('cancelled', 'returned') then raise exception 'invalid_order'; end if;
  if o.payment_status = 'paid' then raise exception 'already_paid'; end if;
  if o.created_at < now() - interval '2 hours' then raise exception 'invalid_order'; end if;
  select currency into c from public.sellers where id = o.seller_id;
  if c is distinct from 'EGP' then raise exception 'unsupported_currency'; end if;
  select * into g from public.seller_gateways where seller_id = o.seller_id and gateway = p_gateway and enabled;
  if not found then raise exception 'gateway_unavailable'; end if;
  if o.total < 1 then raise exception 'invalid_order'; end if;
  update public.orders set payment_method = 'other' where id = o.id and payment_method <> 'other';
  return jsonb_build_object('seller_id', o.seller_id, 'amount_cents', round(o.total * 100)::bigint,
                            'mode', g.mode, 'fields', g.fields, 'sealed', g.sealed,
                            'customer_name', o.customer_name, 'customer_phone', o.customer_phone,
                            'currency', c);
end;
$$;

drop function if exists public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text);

create or replace function public.record_gateway_payment(p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean, p_paymob_order text default null, p_integration text default null, p_currency text default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $function$
declare
  o public.orders%rowtype;
  expected bigint;
  n int;
  v_out text;
  v_ret text;
  v_cur text;
begin
  if p_ref_prefix is null or p_ref_prefix !~ '^[0-9a-f]{32}$' or p_txn is null or btrim(p_txn) = '' or char_length(p_txn) > 64 then
    return 'invalid';
  end if;
  select count(*) into n from public.orders where seller_id = p_seller and source = 'storefront' and left(public_id, 32) = p_ref_prefix;
  if n <> 1 then return 'unknown_order'; end if;
  select * into o from public.orders where seller_id = p_seller and left(public_id, 32) = p_ref_prefix for update;
  select currency into v_cur from public.sellers where id = o.seller_id;
  expected := round(o.total * 100)::bigint;
  if exists (select 1 from public.order_payments where gateway = p_gateway and provider_txn = p_txn) then
    return 'duplicate';
  end if;
  if not p_success then
    v_out := 'failed'; v_ret := 'failed';
  elsif p_currency is not null and p_currency is distinct from v_cur then
    -- money moved in another currency: the amount in cents cannot be trusted against this order
    v_out := 'currency_mismatch'; v_ret := 'currency_mismatch';
  elsif p_paymob_order is not null and (
        (o.paymob_order_id is not null and o.paymob_order_id <> p_paymob_order)
        or exists (select 1 from public.order_payments x where x.order_id = o.id and x.paymob_order_id is not null and x.paymob_order_id <> p_paymob_order and x.outcome <> 'order_mismatch')) then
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
          case when v_out in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch','currency_mismatch') then 'open' end);
  if v_out = 'paid' then
    update public.orders set payment_status = 'paid', payment_method = 'other' where id = o.id;
  end if;
  return v_ret;
end;
$function$;

revoke all on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text, text) to service_role;

-- audit: google.rotation_failed, one fixed token (no free text), target = the user
CREATE OR REPLACE FUNCTION public.audit_log_sanitize()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'admin.signed_in', 'settings.updated', 'seller.status_changed', 'audit.purged', 'help_ticket.deleted', 'help.staff_reply', 'help.admin_reply', 'help.admin_note', 'help.ticket_status', 'payment.exception_reviewed', 'google.rotation_failed') then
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
      when new.action = 'google.rotation_failed' and k = 'reason' then v in ('"rotation_failed"'::jsonb, '"cleanup_failed"'::jsonb)
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'audit_details_rejected';
    end if;
  end loop;
  return new;
end;
$function$;

create or replace function public.audit_google_rotation_failed(p_user uuid, p_reason text default 'rotation_failed') returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_user is null or p_reason not in ('rotation_failed', 'cleanup_failed') then raise exception 'invalid_request'; end if;
  insert into public.audit_log (action, target_type, target_id, details)
  values ('google.rotation_failed', 'user', p_user::text, jsonb_build_object('reason', p_reason));
end;
$$;
revoke all on function public.audit_google_rotation_failed(uuid, text) from public, anon, authenticated;
grant execute on function public.audit_google_rotation_failed(uuid, text) to service_role;
