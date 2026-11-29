-- Round 3 hardening.
--   1. create_order: order + items in ONE transaction (no half-created orders).
--   2. Order total overflow: one limit set, enforced before numeric(12,2) can overflow.
--   3. Audit log: per-action allowlist of keys, value shapes and targets.
--   4. Free plan limit: one range (1..10000) in the database, Zod and the admin form.
-- Limits must match src/lib/limits.json (a unit test compares them).

-- ---------------------------------------------------------------------------
-- 4. Free plan limit range, defined once
-- ---------------------------------------------------------------------------
create or replace function public.free_plan_limit_min() returns integer
language sql immutable as $$ select 1 $$;
create or replace function public.free_plan_limit_max() returns integer
language sql immutable as $$ select 10000 $$;

create or replace function public.free_plan_limit() returns integer
language sql stable security definer set search_path = public as $$
  select least(greatest(coalesce(
    (select (value ->> 'freePlanMonthlyOrders')::int
       from public.platform_settings where key = 'platform'),
    50
  ), public.free_plan_limit_min()), public.free_plan_limit_max());
$$;

alter table public.platform_settings drop constraint if exists platform_settings_limit_range;
alter table public.platform_settings add constraint platform_settings_limit_range check (
  key <> 'platform'
  or (
    jsonb_typeof(value -> 'freePlanMonthlyOrders') = 'number'
    and (value ->> 'freePlanMonthlyOrders') ~ '^[0-9]{1,5}$'
    and (value ->> 'freePlanMonthlyOrders')::integer between 1 and 10000
  )
);

create or replace function public.admin_update_settings(p_settings jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  limit_value integer;
  clean jsonb;
begin
  perform public.assert_admin_aal2();
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'invalid_settings';
  end if;
  if jsonb_typeof(p_settings -> 'freePlanMonthlyOrders') is distinct from 'number'
     or (p_settings ->> 'freePlanMonthlyOrders') !~ '^[0-9]{1,5}$' then
    raise exception 'invalid_settings';
  end if;
  limit_value := (p_settings ->> 'freePlanMonthlyOrders')::integer;
  if limit_value < public.free_plan_limit_min() or limit_value > public.free_plan_limit_max() then
    raise exception 'invalid_settings';
  end if;
  clean := jsonb_build_object(
    'platformName', left(coalesce(nullif(btrim(p_settings ->> 'platformName'), ''), 'Orderly'), 60),
    'freePlanMonthlyOrders', limit_value,
    'supportWhatsapp', left(regexp_replace(coalesce(p_settings ->> 'supportWhatsapp', ''), '[^0-9+]', '', 'g'), 20),
    'maintenanceMode', coalesce((p_settings ->> 'maintenanceMode')::boolean, false)
  );
  insert into public.platform_settings (key, value, updated_at)
  values ('platform', clean, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('settings.updated', auth.uid(), 'platform_settings', 'platform',
          jsonb_build_object('freePlanMonthlyOrders', limit_value,
                             'maintenanceMode', clean -> 'maintenanceMode'));
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Order total overflow
-- ---------------------------------------------------------------------------
-- numeric(12,2) holds 9,999,999,999.99. An order total is capped at 100,000,000,
-- a line price at 1,000,000 with at most 2 decimals, a quantity at 9,999.
create or replace function public.max_order_total() returns numeric
language sql immutable as $$ select 100000000::numeric $$;

alter table public.order_items drop constraint if exists order_items_price_max;
alter table public.order_items add constraint order_items_price_max
  check (price <= 1000000);
alter table public.orders drop constraint if exists orders_total_max;
alter table public.orders add constraint orders_total_max
  check (total <= 100000000);

create or replace function public.recalculate_order_total() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  target uuid := coalesce(new.order_id, old.order_id);
  new_total numeric;
begin
  select coalesce(sum(i.quantity::numeric * i.price), 0) into new_total
    from public.order_items i where i.order_id = target;
  if new_total > public.max_order_total() then
    raise exception 'order_total_too_large';
  end if;
  update public.orders o set total = new_total where o.id = target;
  return null;
end;
$$;

-- Validates an items payload before anything is written. Raises invalid_items or
-- order_total_too_large. Used by create_order and update_order_details.
create or replace function public.validate_order_items(p_items jsonb) returns void
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  e jsonb;
  qty numeric;
  price numeric;
  running numeric := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 100 then
    raise exception 'invalid_items';
  end if;
  for e in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(e) <> 'object'
       or jsonb_typeof(e -> 'name') is distinct from 'string'
       or jsonb_typeof(e -> 'quantity') is distinct from 'number'
       or jsonb_typeof(e -> 'price') is distinct from 'number' then
      raise exception 'invalid_items';
    end if;
    if char_length(e ->> 'name') not between 1 and 120 then raise exception 'invalid_items'; end if;
    -- text -> numeric never overflows here: jsonb numbers are already numeric
    qty := (e -> 'quantity')::text::numeric;
    price := (e -> 'price')::text::numeric;
    if qty <> trunc(qty) or qty < 1 or qty > 9999 then raise exception 'invalid_items'; end if;
    if price < 0 or price > 1000000 or price <> round(price, 2) then raise exception 'invalid_items'; end if;
    running := running + qty * price;
    if running > public.max_order_total() then raise exception 'order_total_too_large'; end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Atomic order creation
-- ---------------------------------------------------------------------------
-- One RPC = one transaction. SECURITY INVOKER: RLS (orders_insert_own), the
-- orders_before_insert trigger (suspension, maintenance, free plan limit) and the
-- order_items policies all apply exactly as for direct inserts. seller_id is
-- always auth.uid(); a seller_id inside p_order is ignored.
create or replace function public.create_order(p_order jsonb, p_items jsonb) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  new_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if p_order is null or jsonb_typeof(p_order) <> 'object' then
    raise exception 'invalid_order';
  end if;
  perform public.validate_order_items(p_items);

  insert into public.orders (seller_id, customer_name, customer_phone, customer_address,
                             channel, notes, payment_method, payment_status, delivery_status)
  values (auth.uid(),
          p_order ->> 'customer_name',
          p_order ->> 'customer_phone',
          nullif(p_order ->> 'customer_address', ''),
          p_order ->> 'channel',
          nullif(p_order ->> 'notes', ''),
          p_order ->> 'payment_method',
          p_order ->> 'payment_status',
          p_order ->> 'delivery_status')
  returning id into new_id;

  insert into public.order_items (order_id, name, quantity, price, position)
  select new_id, e.value ->> 'name', (e.value ->> 'quantity')::integer,
         (e.value ->> 'price')::numeric, (e.ord - 1)::integer
    from jsonb_array_elements(p_items) with ordinality as e(value, ord);
  return new_id;
end;
$$;
revoke all on function public.create_order(jsonb, jsonb) from public, anon;
grant execute on function public.create_order(jsonb, jsonb) to authenticated;

create or replace function public.update_order_details(
  p_order_id uuid,
  p_order jsonb,
  p_items jsonb
) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  updated_id uuid;
begin
  perform public.validate_order_items(p_items);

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

  delete from public.order_items where order_id = p_order_id;
  insert into public.order_items (order_id, name, quantity, price, position)
  select p_order_id, e.value ->> 'name', (e.value ->> 'quantity')::integer,
         (e.value ->> 'price')::numeric, (e.ord - 1)::integer
    from jsonb_array_elements(p_items) with ordinality as e(value, ord);
  return p_order_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Audit log allowlist
-- ---------------------------------------------------------------------------
-- Replaces the key-name blocklist. An entry is stored only when its action is
-- known, its target type and id have the expected shape, and every detail key is
-- on that action's list with a value of the expected type and range. Free text is
-- never accepted, so personal data cannot hide under a harmless key name.
-- (Mirror: src/lib/audit-details.ts)
create or replace function public.audit_log_sanitize() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'settings.updated', 'seller.status_changed', 'audit.purged') then
    raise exception 'audit_action_not_allowed';
  end if;
  if new.details is null or jsonb_typeof(new.details) <> 'object' then
    raise exception 'audit_details_rejected';
  end if;

  -- target shape
  if new.action = 'admin.bootstrap' then
    ok := new.target_type = 'admin' and new.target_id ~ '^[0-9a-f-]{36}$';
  elsif new.action = 'settings.updated' then
    ok := new.target_type = 'platform_settings' and new.target_id = 'platform';
  elsif new.action = 'seller.status_changed' then
    ok := new.target_type = 'seller' and new.target_id ~ '^[0-9a-f-]{36}$';
  else
    ok := new.target_type = 'audit_log' and new.target_id is null;
  end if;
  if not ok then raise exception 'audit_target_rejected'; end if;

  for k, v in select key, value from jsonb_each(new.details) loop
    ok := case
      when new.action = 'admin.bootstrap' and k = 'method' then v = '"bootstrap_token"'::jsonb
      when new.action = 'settings.updated' and k = 'freePlanMonthlyOrders' then
        jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,5}$'
        and v::text::integer between public.free_plan_limit_min() and public.free_plan_limit_max()
      when new.action = 'settings.updated' and k = 'maintenanceMode' then jsonb_typeof(v) = 'boolean'
      when new.action = 'seller.status_changed' and k = 'status' then v in ('"active"'::jsonb, '"suspended"'::jsonb)
      when new.action = 'audit.purged' and k = 'removed' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,15}$'
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'audit_details_rejected';
    end if;
  end loop;
  return new;
end;
$$;
