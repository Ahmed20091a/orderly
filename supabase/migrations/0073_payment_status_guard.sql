-- 0073: recording a cash payment on your own order stays a direct update, but once gateway money
-- is involved (a payment row shows money moved, held or mismatched) the paid flag may only come
-- from the gateway path. A failed attempt does not block taking cash instead.

-- SECURITY INVOKER on purpose: current_user must be the role running the UPDATE (authenticated
-- through the API, service_role on the gateway path), not the function owner.
create or replace function public.orders_payment_status_guard() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user = 'authenticated'
     and new.payment_status = 'paid' and old.payment_status is distinct from 'paid'
     and exists (select 1 from public.order_payments p
                  where p.order_id = old.id and p.outcome in ('paid', 'amount_mismatch', 'duplicate_paid', 'order_closed', 'order_mismatch')) then
    raise exception 'gateway_paid_only';
  end if;
  return new;
end $$;

drop trigger if exists orders_payment_status_guard on public.orders;
create trigger orders_payment_status_guard before update on public.orders
  for each row execute function public.orders_payment_status_guard();
