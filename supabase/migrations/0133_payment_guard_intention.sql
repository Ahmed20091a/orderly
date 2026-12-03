-- 0133: a seller cannot mark a gateway-bound order paid by hand (ChatGPT round-6, finding 11.2).
-- 0073 refused the unpaid->paid flip only once an order_payments row existed. An order that already
-- has a Paymob intention (orders.paymob_order_id, set by record_gateway_intention at pay start) but no
-- payment row yet could still be flipped by its seller through the raw API. The guard now also covers
-- that window: money for a gateway-bound order is recorded by record_gateway_payment (HMAC-verified)
-- only. Manual orders (cash, InstaPay, wallets) with no gateway intention are unchanged.
-- Function replace only: no schema change, the previous app deploy works unchanged.
create or replace function public.orders_payment_status_guard() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if current_user = 'authenticated'
     and new.payment_status = 'paid' and old.payment_status is distinct from 'paid'
     and (old.paymob_order_id is not null
          or exists (select 1 from public.order_payments p
                      where p.order_id = old.id and p.outcome in ('paid', 'amount_mismatch', 'duplicate_paid', 'order_closed', 'order_mismatch'))) then
    raise exception 'gateway_paid_only';
  end if;
  return new;
end $$;

insert into public.schema_migrations (version, name) values
  ('0133', 'payment_guard_intention')
on conflict (version) do nothing;
