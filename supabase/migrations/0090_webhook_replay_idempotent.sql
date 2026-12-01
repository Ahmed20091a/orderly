-- Round 9 (Gemini review): concurrent webhook replays must be safe at DB level.
-- 0082 dropped 0081's duplicate early-return; a same-transaction replay therefore fell through to
-- 'duplicate_paid' (noise review rows), and a same-txn race against a DIFFERENT order raised
-- unique_violation (500) instead of a clean 'duplicate'. This restores the early-return after the
-- order row lock (so it sees committed inserts) and catches unique_violation as 'duplicate'.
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
  if p_success is null then return 'invalid'; end if;
  if p_ref_prefix is null or p_ref_prefix !~ '^[0-9a-f]{32}$' or p_txn is null or btrim(p_txn) = '' or char_length(p_txn) > 64 then
    return 'invalid';
  end if;
  select count(*) into n from public.orders where seller_id = p_seller and source = 'storefront' and left(public_id, 32) = p_ref_prefix;
  if n <> 1 then return 'unknown_order'; end if;
  select * into o from public.orders where seller_id = p_seller and left(public_id, 32) = p_ref_prefix for update;
  select currency into v_cur from public.sellers where id = o.seller_id;
  expected := round(o.total * 100)::bigint;
  -- fast path under the order row lock: a replay that committed before we got the lock
  if exists (select 1 from public.order_payments where gateway = p_gateway and provider_txn = p_txn) then
    return 'duplicate';
  end if;
  if not p_success then
    v_out := 'failed'; v_ret := 'failed';
  elsif p_currency is null or p_currency is distinct from v_cur then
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
exception
  -- same provider_txn committed concurrently on another connection (e.g. a retry raced a
  -- different order's callback): the unique index decides, and the loser is a clean duplicate
  when unique_violation then
    return 'duplicate';
end;
$function$;
