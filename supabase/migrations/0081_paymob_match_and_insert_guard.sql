-- Round 7, compatible with deployed e1ceb9c (it always sends the Paymob order id, and /api/pay/start records the
-- intention before the customer is redirected).

-- 1. A success must be tied to its intention: callback order id present, intention recorded, and equal.
CREATE OR REPLACE FUNCTION public.record_gateway_payment(p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean, p_paymob_order text DEFAULT NULL::text, p_integration text DEFAULT NULL::text, p_currency text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  elsif p_paymob_order is null or o.paymob_order_id is null or (
        o.paymob_order_id <> p_paymob_order
        or exists (select 1 from public.order_payments x where x.order_id = o.id and x.paymob_order_id is not null and x.paymob_order_id <> p_paymob_order and x.outcome <> 'order_mismatch')) then
    v_out := 'order_mismatch'; v_ret := 'order_mismatch';
  elsif o.review_status = 'rejected' or o.status in ('cancelled', 'returned') then
    v_out := 'order_closed'; v_ret := 'order_closed';
  elsif o.payment_status in ('paid', 'refunded') then
    -- a refunded order is final too: the gateway path may not flip it back to paid, the money is held for review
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

-- 2. Merchant inserts: a new order starts unpaid with a zero total (the total comes from the lines). The merchant
--    may still move it along the cash table afterwards. Before this, a direct INSERT could create a paid or
--    refunded order with any total, and create_order with 'paid' failed on the line insert (order_final).
create or replace function public.orders_insert_normalize()
 returns trigger
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if current_user <> 'authenticated' then return new; end if;
  if new.payment_status is distinct from 'unpaid' then raise exception 'invalid_payment_transition'; end if;
  new.total := 0;
  return new;
end $function$;
drop trigger if exists orders_insert_normalize on public.orders;
create trigger orders_insert_normalize before insert on public.orders
  for each row execute function public.orders_insert_normalize();

create or replace function public.create_order(p_order jsonb, p_items jsonb)
 returns uuid
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare
  new_id uuid;
  want text;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if p_order is null or jsonb_typeof(p_order) <> 'object' then
    raise exception 'invalid_order';
  end if;
  perform public.validate_order_items(p_items);
  want := coalesce(p_order ->> 'payment_status', 'unpaid');

  insert into public.orders (seller_id, customer_name, customer_phone, customer_address,
                             channel, notes, payment_method, payment_status, delivery_status)
  values (auth.uid(),
          p_order ->> 'customer_name',
          p_order ->> 'customer_phone',
          nullif(p_order ->> 'customer_address', ''),
          p_order ->> 'channel',
          nullif(p_order ->> 'notes', ''),
          p_order ->> 'payment_method',
          'unpaid',
          p_order ->> 'delivery_status')
  returning id into new_id;

  insert into public.order_items (order_id, name, quantity, price, position)
  select new_id, e.value ->> 'name', (e.value ->> 'quantity')::integer,
         (e.value ->> 'price')::numeric, (e.ord - 1)::integer
    from jsonb_array_elements(p_items) with ordinality as e(value, ord);

  -- the requested status goes through the same transition table as any later change (unpaid -> partial or paid)
  if want <> 'unpaid' then
    update public.orders set payment_status = want where id = new_id;
  end if;
  return new_id;
end;
$function$;

-- 3. currency_mismatch rows are admin-reviewable exceptions like the other held-money outcomes.
create or replace function public.admin_review_payment_exception(p_id uuid, p_state text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_state, '') not in ('refund_requested', 'refunded', 'kept') then raise exception 'invalid_state'; end if;
  update public.order_payments set review_state = p_state, reviewed_at = now()
    where id = p_id and outcome in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch','currency_mismatch');
  if not found then raise exception 'not_found'; end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('payment.exception_reviewed', auth.uid(), 'order_payment', p_id::text, jsonb_build_object('state', p_state));
  return jsonb_build_object('ok', true);
end;
$function$;

create or replace function public.admin_payment_exceptions()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  perform public.assert_admin_aal2();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'outcome', p.outcome, 'state', p.review_state, 'amount_cents', p.amount_cents,
      'expected_cents', round(o.total * 100)::bigint, 'order_ref', left(o.public_id, 12), 'seller_id', p.seller_id,
      'gateway', p.gateway, 'txn', p.provider_txn, 'paymob_order_id', p.paymob_order_id, 'integration_id', p.integration_id,
      'created_at', p.created_at) order by p.created_at desc)
    from public.order_payments p join public.orders o on o.id = p.order_id
    where p.outcome in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch','currency_mismatch')), '[]'::jsonb);
end;
$function$;

revoke all on function public.orders_insert_normalize() from public, anon, authenticated;
