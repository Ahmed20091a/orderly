-- 0076: an order that has taken money is final. From a merchant session (current_user =
-- authenticated) its lines cannot be edited or deleted and the order row cannot be deleted;
-- payment_status may only move along the cash/refund table below. Service and definer paths
-- (gateway webhook, admin RPCs) run as the owner and are unaffected.

create or replace function public.order_items_final_guard() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
declare o public.orders%rowtype;
begin
  if current_user <> 'authenticated' then return coalesce(new, old); end if;
  select * into o from public.orders where id = coalesce(old.order_id, new.order_id);
  if found and o.payment_status in ('paid', 'refunded') then
    raise exception 'order_final';
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists order_items_final_guard on public.order_items;
create trigger order_items_final_guard before insert or update or delete on public.order_items
  for each row execute function public.order_items_final_guard();

create or replace function public.orders_delete_final_guard() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then return old; end if;
  if old.payment_status in ('paid', 'refunded') then raise exception 'order_final'; end if;
  if exists (select 1 from public.order_payments p
              where p.order_id = old.id
                and p.outcome in ('paid', 'amount_mismatch', 'duplicate_paid', 'order_closed', 'order_mismatch', 'currency_mismatch')) then
    raise exception 'order_final';
  end if;
  return old;
end $$;

drop trigger if exists orders_delete_final_guard on public.orders;
create trigger orders_delete_final_guard before delete on public.orders
  for each row execute function public.orders_delete_final_guard();

-- payment_status, merchant view:
--   unpaid  -> partial | paid
--   partial -> paid | refunded | unpaid
--   paid    -> refunded
--   refunded is final. Anything else is refused with invalid_payment_transition.
create or replace function public.orders_payment_transition_guard() returns trigger
language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if new.payment_status is not distinct from old.payment_status then return new; end if;
  if old.payment_status = 'unpaid' and new.payment_status in ('partial', 'paid') then return new; end if;
  if old.payment_status = 'partial' and new.payment_status in ('paid', 'refunded', 'unpaid') then return new; end if;
  if old.payment_status = 'paid' and new.payment_status = 'refunded' then return new; end if;
  raise exception 'invalid_payment_transition';
end $$;

drop trigger if exists orders_payment_transition_guard on public.orders;
create trigger orders_payment_transition_guard before update on public.orders
  for each row execute function public.orders_payment_transition_guard();

-- update_order_details: lines are rewritten BEFORE the header (so marking an order paid and editing
-- its lines in one save still works), and only when they actually changed (so editing the customer
-- name of a paid order does not touch its frozen lines). Same signature, still SECURITY INVOKER.
create or replace function public.update_order_details(
  p_order_id uuid,
  p_order jsonb,
  p_items jsonb
) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  updated_id uuid;
  same boolean;
begin
  perform public.validate_order_items(p_items);

  -- row lock first: concurrent edits of one order serialise here
  perform 1 from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'order_not_found';
  end if;

  select coalesce(
    (select jsonb_agg(jsonb_build_object('n', i.name, 'q', i.quantity, 'p', i.price) order by i.position)
       from public.order_items i where i.order_id = p_order_id), '[]'::jsonb)
    = coalesce(
    (select jsonb_agg(jsonb_build_object('n', e.value ->> 'name', 'q', (e.value ->> 'quantity')::integer, 'p', (e.value ->> 'price')::numeric) order by e.ord)
       from jsonb_array_elements(p_items) with ordinality as e(value, ord)), '[]'::jsonb)
  into same;

  if not same then
    delete from public.order_items where order_id = p_order_id;
    insert into public.order_items (order_id, name, quantity, price, position)
    select p_order_id, e.value ->> 'name', (e.value ->> 'quantity')::integer,
           (e.value ->> 'price')::numeric, (e.ord - 1)::integer
      from jsonb_array_elements(p_items) with ordinality as e(value, ord);
  end if;

  update public.orders set
    customer_name = p_order ->> 'customer_name',
    customer_phone = p_order ->> 'customer_phone',
    customer_address = nullif(p_order ->> 'customer_address', ''),
    channel = p_order ->> 'channel',
    notes = nullif(p_order ->> 'notes', ''),
    payment_method = p_order ->> 'payment_method',
    payment_status = p_order ->> 'payment_status',
    delivery_status = p_order ->> 'delivery_status',
    updated_at = now()
  where id = p_order_id
  returning id into updated_id;

  if updated_id is null then
    raise exception 'order_not_found';
  end if;
  return p_order_id;
end;
$$;
