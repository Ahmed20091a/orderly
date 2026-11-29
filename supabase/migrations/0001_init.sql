-- Orderly — schema, row level security and guards
-- Run in the Supabase SQL editor (or `supabase db push`) before starting the app.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.sellers (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  store_name text not null check (char_length(store_name) between 2 and 80),
  owner_name text not null default '',
  phone text not null default '',
  whatsapp text not null default '',
  currency text not null default 'EGP' check (currency in ('EGP', 'SAR', 'AED', 'USD')),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.sellers (id) on delete cascade,
  -- Public tracking token: 192 random bits (24 bytes, 48 hex), never a sequential number.
  public_id text not null unique default encode(gen_random_bytes(24), 'hex'),
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  customer_phone text not null check (char_length(customer_phone) between 8 and 20),
  customer_address text,
  channel text not null default 'whatsapp' check (channel in ('whatsapp', 'facebook', 'instagram', 'other')),
  notes text,
  status text not null default 'new'
    check (status in ('new', 'confirmed', 'preparing', 'shipped', 'delivered', 'cancelled', 'returned')),
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'partial', 'paid', 'refunded')),
  payment_method text not null default 'cash'
    check (payment_method in ('cash', 'instapay', 'vodafone_cash', 'other')),
  delivery_status text not null default 'pending'
    check (delivery_status in ('pending', 'out_for_delivery', 'delivered', 'failed')),
  total numeric(12, 2) not null default 0 check (total >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  quantity integer not null check (quantity > 0 and quantity <= 9999),
  price numeric(12, 2) not null check (price >= 0),
  position integer not null default 0
);

-- Admin membership lives in its own table, written only from the database.
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_log (
  id bigserial primary key,
  action text not null,
  actor_id uuid,
  actor_email text,
  target_type text,
  target_id text,
  details jsonb,
  created_at timestamptz not null default now()
);

create index if not exists orders_seller_created_idx on public.orders (seller_id, created_at desc);
create index if not exists orders_status_idx on public.orders (status);
create index if not exists order_items_order_idx on public.order_items (order_id);
create index if not exists audit_log_created_idx on public.audit_log (created_at desc);

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------

create or replace function public.jwt_role() returns text
language sql stable as $$
  select coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', 'anon');
$$;

-- Reads admins even though the table has no policies (security definer).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;

create or replace function public.free_plan_limit() returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select (value ->> 'freePlanMonthlyOrders')::int
       from public.platform_settings where key = 'platform'),
    50
  );
$$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------

-- Suspended sellers cannot create orders, and the free plan limit is enforced
-- in the database, not only in the app.
create or replace function public.orders_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  seller_status text;
  used integer;
  limit_count integer;
begin
  select status into seller_status from public.sellers where id = new.seller_id;
  if seller_status is null then
    raise exception 'seller_not_found';
  end if;
  if seller_status <> 'active' then
    raise exception 'seller_suspended';
  end if;

  limit_count := public.free_plan_limit();
  select count(*) into used
    from public.orders
   where seller_id = new.seller_id
     and created_at >= date_trunc('month', now());
  if used >= limit_count then
    raise exception 'free_plan_limit_reached';
  end if;

  new.public_id := encode(gen_random_bytes(24), 'hex');
  return new;
end;
$$;

create trigger orders_before_insert_guard
before insert on public.orders
for each row execute function public.orders_before_insert();

-- The public token is generated once and can never be rewritten.
create or replace function public.orders_protect_public_id() returns trigger
language plpgsql as $$
begin
  if new.public_id <> old.public_id then
    raise exception 'public_id_is_immutable';
  end if;
  if new.seller_id <> old.seller_id then
    raise exception 'seller_id_is_immutable';
  end if;
  return new;
end;
$$;

create trigger orders_protect_public_id
before update on public.orders
for each row execute function public.orders_protect_public_id();

create trigger orders_touch_updated_at
before update on public.orders
for each row execute function public.touch_updated_at();

create trigger sellers_touch_updated_at
before update on public.sellers
for each row execute function public.touch_updated_at();

-- Order total always follows its items.
create or replace function public.recalculate_order_total() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  target uuid := coalesce(new.order_id, old.order_id);
begin
  update public.orders o
     set total = coalesce(
       (select sum(i.quantity * i.price) from public.order_items i where i.order_id = target),
       0
     )
   where o.id = target;
  return null;
end;
$$;

create trigger order_items_recalculate_total
after insert or update or delete on public.order_items
for each row execute function public.recalculate_order_total();

-- The audit log is append only: no update, no delete, from any client.
create or replace function public.audit_log_append_only() returns trigger
language plpgsql as $$
begin
  if coalesce(current_setting('orderly.audit_maintenance', true), 'off') = 'on' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  raise exception 'audit_log_is_append_only';
end;
$$;

create trigger audit_log_no_change
before update or delete on public.audit_log
for each row execute function public.audit_log_append_only();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.sellers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.admins enable row level security;
alter table public.platform_settings enable row level security;
alter table public.audit_log enable row level security;

-- sellers: a seller sees and edits only their own row
drop policy if exists sellers_select_own on public.sellers;
create policy sellers_select_own on public.sellers
  for select to authenticated
  using (id = auth.uid());

drop policy if exists sellers_insert_own on public.sellers;
create policy sellers_insert_own on public.sellers
  for insert to authenticated
  with check (id = auth.uid() and status = 'active');

drop policy if exists sellers_update_own on public.sellers;
create policy sellers_update_own on public.sellers
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- orders: only the owning seller
drop policy if exists orders_select_own on public.orders;
create policy orders_select_own on public.orders
  for select to authenticated
  using (seller_id = auth.uid());

drop policy if exists orders_insert_own on public.orders;
create policy orders_insert_own on public.orders
  for insert to authenticated
  with check (
    seller_id = auth.uid()
    and exists (
      select 1 from public.sellers s where s.id = auth.uid() and s.status = 'active'
    )
  );

drop policy if exists orders_update_own on public.orders;
create policy orders_update_own on public.orders
  for update to authenticated
  using (seller_id = auth.uid())
  with check (seller_id = auth.uid());

drop policy if exists orders_delete_own on public.orders;
create policy orders_delete_own on public.orders
  for delete to authenticated
  using (seller_id = auth.uid());

-- order_items: reachable only through an order the caller owns
drop policy if exists order_items_select_own on public.order_items;
create policy order_items_select_own on public.order_items
  for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.seller_id = auth.uid()));

drop policy if exists order_items_insert_own on public.order_items;
create policy order_items_insert_own on public.order_items
  for insert to authenticated
  with check (exists (select 1 from public.orders o where o.id = order_id and o.seller_id = auth.uid()));

drop policy if exists order_items_update_own on public.order_items;
create policy order_items_update_own on public.order_items
  for update to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.seller_id = auth.uid()))
  with check (exists (select 1 from public.orders o where o.id = order_id and o.seller_id = auth.uid()));

drop policy if exists order_items_delete_own on public.order_items;
create policy order_items_delete_own on public.order_items
  for delete to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.seller_id = auth.uid()));

-- admins: no policy at all. Nobody but the service role can read or write it,
-- so a normal user can never grant themselves admin.
-- platform_settings: readable by everyone, writable only by the service role.
drop policy if exists platform_settings_read on public.platform_settings;
create policy platform_settings_read on public.platform_settings
  for select to anon, authenticated
  using (true);

-- audit_log: no policy. Reads and writes go through the service role only.

-- ---------------------------------------------------------------------------
-- Privileges (column level, so a seller cannot touch protected columns)
-- ---------------------------------------------------------------------------

revoke all on public.sellers from anon, authenticated;
grant select on public.sellers to authenticated;
grant insert (id, email, store_name, owner_name, phone, whatsapp, currency)
  on public.sellers to authenticated;
grant update (store_name, owner_name, phone, whatsapp, currency, updated_at)
  on public.sellers to authenticated;

revoke all on public.orders from anon, authenticated;
grant select on public.orders to authenticated;
grant insert (seller_id, customer_name, customer_phone, customer_address, channel, notes,
              payment_status, payment_method, delivery_status, total)
  on public.orders to authenticated;
grant update (customer_name, customer_phone, customer_address, channel, payment_method,
              total, status, payment_status, delivery_status, notes, updated_at)
  on public.orders to authenticated;
grant delete on public.orders to authenticated;

revoke all on public.order_items from anon, authenticated;
grant select, insert, update, delete on public.order_items to authenticated;

revoke all on public.admins from anon, authenticated;
revoke all on public.audit_log from anon, authenticated;
revoke insert, update, delete on public.platform_settings from anon, authenticated;
grant select on public.platform_settings to anon, authenticated;

grant all on public.admins to service_role;
-- Second line of defence: even a role that somehow gets UPDATE/DELETE is
-- stopped by the trigger below.
create or replace function public.prevent_audit_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_log_is_append_only';
end;
$$;

create trigger audit_log_no_update_delete
before update or delete on public.audit_log
for each row execute function public.prevent_audit_mutation();

grant insert, select on public.audit_log to service_role;
revoke update, delete, truncate on public.audit_log from service_role;
grant all on public.platform_settings to service_role;
grant all on public.sellers to service_role;
grant all on public.orders to service_role;
grant all on public.order_items to service_role;
grant usage, select on sequence public.audit_log_id_seq to service_role;

revoke execute on function public.is_admin() from public, anon, authenticated;
revoke execute on function public.free_plan_limit() from public, anon;
grant execute on function public.free_plan_limit() to authenticated, service_role;
