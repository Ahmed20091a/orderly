-- 0023: a payment callback with an empty transaction id is refused inside the database too. Additive.
-- Rollback: recreate record_gateway_payment from 0010.

create or replace function public.record_gateway_payment(p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders%rowtype;
  expected bigint;
  n int;
begin
  if p_ref_prefix is null or p_ref_prefix !~ '^[0-9a-f]{32}$' or p_txn is null or btrim(p_txn) = '' or char_length(p_txn) > 64 then
    return 'invalid';
  end if;
  select count(*) into n from public.orders where seller_id = p_seller and left(public_id, 32) = p_ref_prefix;
  if n <> 1 then return 'unknown_order'; end if;
  select * into o from public.orders where seller_id = p_seller and left(public_id, 32) = p_ref_prefix for update;
  expected := round(o.total * 100)::bigint;
  if exists (select 1 from public.order_payments where gateway = p_gateway and provider_txn = p_txn) then
    return 'duplicate';
  end if;
  if not p_success then
    insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
    values (o.id, o.seller_id, p_gateway, p_txn, coalesce(p_amount_cents, 0), 'failed');
    return 'failed';
  end if;
  if p_amount_cents is distinct from expected then
    insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
    values (o.id, o.seller_id, p_gateway, p_txn, coalesce(p_amount_cents, 0), 'amount_mismatch');
    return 'amount_mismatch';
  end if;
  insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
  values (o.id, o.seller_id, p_gateway, p_txn, p_amount_cents, 'paid');
  update public.orders set payment_status = 'paid', payment_method = 'other' where id = o.id;
  return 'paid';
end;
$$;
