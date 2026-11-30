-- 0020: fixes from the independent database review (additive, reversible; rollback at the bottom).

-- 1) The order total is only ever written by recalculate_order_total(); sellers cannot patch it directly.
revoke update (total) on public.orders from authenticated;

-- 2) (these two triggers run as the caller on purpose, so current_user tells the app role from the owner)
--    An order that counts against this month's free-plan quota cannot be deleted by the seller
--    (it can be cancelled, which frees the quota the correct way). Cascades from account deletion pass.
create or replace function public.orders_before_delete_quota() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if pg_trigger_depth() > 1 or current_user <> 'authenticated' then
    return old;
  end if;
  if old.review_status = 'accepted' and old.status not in ('cancelled', 'returned')
     and old.created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' then
    raise exception 'order_counted_this_month';
  end if;
  return old;
end;
$$;
drop trigger if exists orders_delete_quota on public.orders;
create trigger orders_delete_quota before delete on public.orders for each row execute function public.orders_before_delete_quota();

-- 3) Items of a storefront order that is still waiting for review cannot be edited directly by the seller.
create or replace function public.order_items_lock_pending() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare o public.orders%rowtype;
begin
  if current_user <> 'authenticated' then
    return coalesce(new, old);
  end if;
  select * into o from public.orders where id = coalesce(new.order_id, old.order_id);
  if found and o.source = 'storefront' and o.review_status = 'pending' then
    raise exception 'order_pending_review';
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists order_items_lock_pending on public.order_items;
create trigger order_items_lock_pending before insert or update or delete on public.order_items for each row execute function public.order_items_lock_pending();

-- 4) Same search_path discipline everywhere.
alter function public.is_admin() set search_path = public, pg_temp;
alter function public.free_plan_limit() set search_path = public, pg_temp;
alter function public.admin_set_seller_status(uuid, text) set search_path = public, pg_temp;
alter function public.recalculate_order_total() set search_path = public, pg_temp;
alter function public.assert_admin_aal2() set search_path = public, pg_temp;

-- Rollback:
--   grant update (total) on public.orders to authenticated;
--   drop trigger orders_delete_quota on public.orders; drop function public.orders_before_delete_quota();
--   drop trigger order_items_lock_pending on public.order_items; drop function public.order_items_lock_pending();
