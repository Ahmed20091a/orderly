-- 0095: reviewer round 3 tightenings on record_gateway_payment. No contract change for the
-- deployed caller (webhook already validates HMAC + integration allowlist before calling).
-- 1) Both order-lookup queries now use the IDENTICAL where clause (seller + storefront + ref).
-- 2) The 32-hex payment reference is enforced unique per seller at the database level
--    (partial unique index), not just relied on as random.
-- 3) p_gateway allowlist ('paymob' only), p_seller must exist, and the seller must have a
--    gateway row for p_gateway (binds seller+gateway inside the function too).
-- 4) The order_mismatch condition is named booleans with a comment per branch.

-- (2) unique payment reference per seller for storefront orders
create unique index if not exists orders_seller_storefront_ref_key
  on public.orders (seller_id, left(public_id, 32)) where source = 'storefront';

create or replace function public.record_gateway_payment(p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean, p_paymob_order text default null::text, p_integration text default null::text, p_currency text default null::text)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  o public.orders%rowtype;
  expected bigint;
  n int;
  v_out text;
  v_ret text;
  v_cur text;
  v_constraint text;
  v_no_paymob_order boolean;
  v_conflicting_paymob_order boolean;
  v_order_mismatch boolean;
begin
  if p_success is null then return 'invalid'; end if;
  -- (3) gateway allowlist: the only gateway the platform records through this function.
  if p_gateway is null or p_gateway <> 'paymob' then return 'invalid'; end if;
  if p_ref_prefix is null or p_ref_prefix !~ '^[0-9a-f]{32}$' or p_txn is null or btrim(p_txn) = '' or char_length(p_txn) > 64 then
    return 'invalid';
  end if;
  -- (3) seller must exist and must actually have this gateway configured.
  select currency into v_cur from public.sellers where id = p_seller;
  if not found then return 'unknown_seller'; end if;
  if not exists (select 1 from public.seller_gateways sg where sg.seller_id = p_seller and sg.gateway = p_gateway) then
    return 'invalid';
  end if;
  -- (1) identical where clause in both lookups: seller + storefront + reference.
  select count(*) into n from public.orders where seller_id = p_seller and source = 'storefront' and left(public_id, 32) = p_ref_prefix;
  if n <> 1 then return 'unknown_order'; end if;
  select * into o from public.orders where seller_id = p_seller and source = 'storefront' and left(public_id, 32) = p_ref_prefix for update;
  expected := round(o.total * 100)::bigint;
  -- fast path under the order row lock: a replay that committed before we got the lock
  if exists (select 1 from public.order_payments where gateway = p_gateway and provider_txn = p_txn) then
    return 'duplicate';
  end if;
  -- (4) named branches of the order-mismatch condition:
  -- v_no_paymob_order: either side is missing the Paymob order id needed to bind payment to order.
  v_no_paymob_order := p_paymob_order is null or o.paymob_order_id is null;
  -- v_conflicting_paymob_order: this order was already tied to a different Paymob order,
  -- or another payment row on this order carries a different non-mismatched Paymob order id.
  v_conflicting_paymob_order := not v_no_paymob_order and (
        o.paymob_order_id <> p_paymob_order
        or exists (select 1 from public.order_payments x where x.order_id = o.id and x.paymob_order_id is not null and x.paymob_order_id <> p_paymob_order and x.outcome <> 'order_mismatch'));
  v_order_mismatch := v_no_paymob_order or v_conflicting_paymob_order;
  if not p_success then
    v_out := 'failed'; v_ret := 'failed';
  elsif p_currency is null or p_currency is distinct from v_cur then
    -- money moved in another currency: the amount in cents cannot be trusted against this order
    v_out := 'currency_mismatch'; v_ret := 'currency_mismatch';
  elsif v_order_mismatch then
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
exception
  -- only the transaction uniqueness race is a clean duplicate; anything else is a data bug
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'order_payments_gateway_provider_txn_key' then
      return 'duplicate';
    end if;
    raise;
end;
$function$;
revoke all on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text, text) from public;
grant execute on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text, text) to service_role;
