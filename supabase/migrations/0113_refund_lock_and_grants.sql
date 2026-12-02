-- 0113 refund hardening (round 25).
-- 1. The order total is frozen once the order is refunded, even when no refund record exists yet
--    (a legacy or half-written row), not only once a record exists.
-- 2. Refund records are append-only for everyone: no service_role write grants, and delete and
--    truncate are refused by triggers (the table owner and superusers can still drop the triggers).
-- Compatible both ways: the deployed app never writes order_refunds directly; every write goes through the
-- SECURITY DEFINER functions (orders_refund_record, seller_mark_refund_state), which run as the table owner.

create or replace function public.orders_total_refund_lock() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- BEFORE ROW trigger: when a concurrent transaction has just set the order to refunded, this update waits
  -- on the row lock and then sees the committed row as OLD, so old.payment_status is already 'refunded'.
  if new.total is distinct from old.total
     and (old.payment_status = 'refunded' or exists (select 1 from public.order_refunds r where r.order_id = old.id)) then
    raise exception 'order_total_locked_by_refund';
  end if;
  return new;
end $$;
revoke all on function public.orders_total_refund_lock() from public, anon, authenticated;

create or replace function public.order_refunds_no_delete() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception 'refund_records_are_permanent';
end $$;
revoke all on function public.order_refunds_no_delete() from public, anon, authenticated;

drop trigger if exists order_refunds_no_delete on public.order_refunds;
create trigger order_refunds_no_delete
  before delete on public.order_refunds
  for each row execute function public.order_refunds_no_delete();

drop trigger if exists order_refunds_no_truncate on public.order_refunds;
create trigger order_refunds_no_truncate
  before truncate on public.order_refunds
  for each statement execute function public.order_refunds_no_delete();

revoke insert, update, delete, truncate on public.order_refunds from service_role;
