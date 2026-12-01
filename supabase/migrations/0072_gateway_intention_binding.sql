-- 0072: store the Paymob order id when the intention is created (the intention response carries
-- intention_order_id, which the transaction callback echoes as order.id). A callback whose Paymob
-- order id was never bound to the order, or that replays an older intention after a new one was
-- created, is now an order_mismatch for the owner to review instead of a silent match.

alter table public.orders add column if not exists paymob_order_id text;

create or replace function public.record_gateway_intention(p_public_id text, p_paymob_order text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  if coalesce(p_public_id, '') !~ '^[0-9a-f]{48}$' or coalesce(p_paymob_order, '') = '' or char_length(p_paymob_order) > 40 then
    return false;
  end if;
  update public.orders set paymob_order_id = left(p_paymob_order, 40)
   where public_id = p_public_id and source = 'storefront' and payment_status <> 'paid';
  get diagnostics n = row_count;
  return n = 1;
end $$;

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
  elsif p_paymob_order is not null and (
        (o.paymob_order_id is not null and o.paymob_order_id <> p_paymob_order)
        or exists (select 1 from public.order_payments x where x.order_id = o.id and x.paymob_order_id is not null and x.paymob_order_id <> p_paymob_order and x.outcome <> 'order_mismatch')) then
    -- replayed or foreign intention: never bound to this order, or superseded by a newer one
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

revoke all on function public.record_gateway_intention(text, text) from public, anon, authenticated;
revoke all on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text) from public, anon, authenticated;
grant execute on function public.record_gateway_intention(text, text) to service_role;
grant execute on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text) to service_role;
