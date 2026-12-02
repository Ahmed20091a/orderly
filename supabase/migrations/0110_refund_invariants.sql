-- 0110: refund invariants for EVERY writer (reviewers' round, 2 Dec 2026).
-- 1. Every transition to payment_status='refunded' creates the refund record, whatever role
--    makes the change (merchant, service role, owner). A zero-total order cannot be refunded:
--    the transition is rejected instead of leaving a refunded label with no record.
-- 2. order_refunds can never hold an amount above the order total, and the money fields
--    (order, amount, method) cannot change after the row exists. Enforced by a trigger, so it
--    holds for owner, service role and the definer paths alike.
-- (supported writers with triggers enabled; a superuser can disable triggers, which no in-database rule can prevent)
-- 3. seller_mark_refund_state checks ownership BEFORE looking at the record, so a caller who does
--    not own the order gets the same answer whether or not a record (or the order) exists.
-- Compatible both ways with the code deployed at 0109: the merchant path behaves exactly as before.

create or replace function public.orders_refund_record() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- one refund cycle per order: once a record exists, the order can neither leave 'refunded'
  -- nor enter it a second time (that would keep a stale final record and create no new one)
  if old.payment_status = 'refunded' and new.payment_status is distinct from 'refunded' then
    raise exception 'refund_cycle_final';
  end if;
  if new.payment_status = 'refunded' and old.payment_status is distinct from 'refunded' then
    if exists (select 1 from public.order_refunds r where r.order_id = old.id) then
      raise exception 'refund_cycle_final';
    end if;
    -- a single statement may not change the total while entering 'refunded' (the record uses the order's own total)
    if new.total is distinct from old.total then
      raise exception 'order_total_locked_by_refund';
    end if;
    if coalesce(old.total, 0) <= 0 then
      raise exception 'refund_amount_invalid';
    end if;
    insert into public.order_refunds (order_id, amount, method, state, created_by)
    values (old.id, old.total, 'full', 'pending', auth.uid())
    on conflict (order_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.orders_refund_record() from public, anon, authenticated;

create or replace function public.order_refunds_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t numeric;
begin
  -- FOR SHARE: a concurrent total change on the same order waits for this insert to commit
  select o.total into t from public.orders o where o.id = new.order_id for share;
  if t is null then raise exception 'refund_not_found'; end if;
  if new.amount > t then raise exception 'refund_exceeds_total'; end if;
  if tg_op = 'UPDATE' and (new.order_id is distinct from old.order_id
                           or new.amount is distinct from old.amount
                           or new.method is distinct from old.method) then
    raise exception 'refund_fields_immutable';
  end if;
  return new;
end $$;
revoke all on function public.order_refunds_guard() from public, anon, authenticated;

drop trigger if exists order_refunds_guard on public.order_refunds;
create trigger order_refunds_guard
  before insert or update on public.order_refunds
  for each row execute function public.order_refunds_guard();

-- 4. The order total is frozen once a refund record exists (a lower total could otherwise drop below the refunded amount).
create or replace function public.orders_total_refund_lock() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.total is distinct from old.total and exists (select 1 from public.order_refunds r where r.order_id = old.id) then
    raise exception 'order_total_locked_by_refund';
  end if;
  return new;
end $$;
revoke all on function public.orders_total_refund_lock() from public, anon, authenticated;
drop trigger if exists orders_total_refund_lock on public.orders;
create trigger orders_total_refund_lock
  before update of total on public.orders
  for each row execute function public.orders_total_refund_lock();

create or replace function public.seller_mark_refund_state(p_order uuid, p_state text, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r public.order_refunds%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_state is null or p_state not in ('completed', 'failed') then raise exception 'invalid_refund_state'; end if;
  -- ownership first: an order that is not yours looks the same whether it exists or not
  if not exists (select 1 from public.orders o where o.id = p_order and o.seller_id = auth.uid()) then
    raise exception 'forbidden';
  end if;
  select * into r from public.order_refunds where order_id = p_order for update;
  if not found then raise exception 'refund_not_found'; end if;
  if r.state <> 'pending' then raise exception 'refund_state_final'; end if;
  update public.order_refunds
    set state = p_state,
        reason = case when nullif(btrim(coalesce(p_reason, '')), '') is not null then left(btrim(p_reason), 200) else reason end,
        updated_at = now()
  where order_id = p_order;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('order.refund_state', auth.uid(), 'order', p_order::text, jsonb_build_object('state', p_state));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.seller_mark_refund_state(uuid, text, text) from public, anon;
grant execute on function public.seller_mark_refund_state(uuid, text, text) to authenticated;
