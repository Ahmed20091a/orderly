-- Round 5: public store page per seller, seller review of store orders, customer accounts.
--
-- Rules this migration enforces in the database (not in the UI):
--   * a store is public only when the seller opted in (store_open) and is active;
--   * the customer sends product ids and quantities only. Names and prices are read from the
--     seller's own product list, so a customer can never set a price;
--   * a store order starts as review_status = 'pending'. It does not count toward the free plan
--     limit until the seller accepts it, so spam cannot use up a seller's quota;
--   * a pending order cannot be moved to confirmed/shipped/etc. except through review_order();
--   * store orders are created only through submit_store_order(), callable by the service role
--     (the server action rate-limits first), never directly by anon or authenticated;
--   * customers read their own orders only through customer_orders(), which returns a short
--     allowlist of fields (no customer phone, address, notes or seller contact details).

-- ---------------------------------------------------------------------------
-- Store settings on sellers
-- ---------------------------------------------------------------------------
alter table public.sellers add column if not exists store_slug text;
alter table public.sellers add column if not exists store_open boolean not null default false;
alter table public.sellers drop constraint if exists sellers_store_slug_format;
alter table public.sellers add constraint sellers_store_slug_format
  check (store_slug is null or store_slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$');
create unique index if not exists sellers_store_slug_unique on public.sellers (store_slug) where store_slug is not null;
-- no grant on the new columns: sellers change them only through set_store()

create or replace function public.reserved_store_slug(p text) returns boolean
language sql immutable as $$
  select p in ('admin','api','login','register','dashboard','track','store','s','account','orders',
               'forgot-password','reset-password','support','orderly','www','static','_next');
$$;

create or replace function public.set_store(p_slug text, p_open boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  slug text := lower(btrim(coalesce(p_slug, '')));
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_open is null then raise exception 'invalid_store'; end if;
  if slug = '' then
    if p_open then raise exception 'invalid_store'; end if;
    update public.sellers set store_open = false, updated_at = now() where id = auth.uid();
    return;
  end if;
  if slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' or slug ~ '--' or public.reserved_store_slug(slug) then
    raise exception 'invalid_store_slug';
  end if;
  begin
    update public.sellers set store_slug = slug, store_open = p_open, updated_at = now() where id = auth.uid();
  exception when unique_violation then
    raise exception 'store_slug_taken';
  end;
  if not found then raise exception 'seller_not_found'; end if;
end;
$$;
revoke all on function public.set_store(text, boolean) from public, anon;
grant execute on function public.set_store(text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Products (per seller)
-- ---------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.sellers (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  price numeric(12, 2) not null check (price >= 0 and price <= 1000000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists products_seller_idx on public.products (seller_id, created_at);
alter table public.products enable row level security;

create or replace function public.products_limit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtext('orderly:products'), hashtext(new.seller_id::text));
  if (select count(*) from public.products where seller_id = new.seller_id) >= 100 then
    raise exception 'products_limit_reached';
  end if;
  return new;
end;
$$;
drop trigger if exists products_limit_guard on public.products;
create trigger products_limit_guard before insert on public.products
for each row execute function public.products_limit();

drop policy if exists products_select_own on public.products;
create policy products_select_own on public.products for select to authenticated using (seller_id = auth.uid());
drop policy if exists products_insert_own on public.products;
create policy products_insert_own on public.products for insert to authenticated
  with check (seller_id = auth.uid() and exists (select 1 from public.sellers s where s.id = auth.uid() and s.status = 'active'));
drop policy if exists products_update_own on public.products;
create policy products_update_own on public.products for update to authenticated
  using (seller_id = auth.uid()) with check (seller_id = auth.uid());
drop policy if exists products_delete_own on public.products;
create policy products_delete_own on public.products for delete to authenticated using (seller_id = auth.uid());

revoke all on public.products from anon, authenticated;
grant select, delete on public.products to authenticated;
grant insert (seller_id, name, price, active) on public.products to authenticated;
grant update (name, price, active) on public.products to authenticated;

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------
create table if not exists public.customers (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  name text not null default '' check (char_length(name) <= 80),
  phone text not null default '' check (char_length(phone) <= 20),
  created_at timestamptz not null default now()
);
alter table public.customers enable row level security;
drop policy if exists customers_select_own on public.customers;
create policy customers_select_own on public.customers for select to authenticated using (id = auth.uid());
drop policy if exists customers_update_own on public.customers;
create policy customers_update_own on public.customers for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke all on public.customers from anon, authenticated;
grant select on public.customers to authenticated;
grant update (name, phone) on public.customers to authenticated;
grant all on public.customers to service_role;

-- A signup is a customer only when the form says so. The seller path is unchanged.
-- Nobody gains admin or any other privilege from this flag: it only picks which profile row is made.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  store text;
  owner text;
  phone text;
begin
  if jsonb_typeof(meta -> 'account_type') = 'string' and meta ->> 'account_type' = 'customer' then
    owner := btrim(regexp_replace(coalesce(case when jsonb_typeof(meta -> 'name') = 'string'
                                                then meta ->> 'name' end, ''), '[[:cntrl:]]', '', 'g'));
    phone := regexp_replace(coalesce(case when jsonb_typeof(meta -> 'phone') = 'string'
                                          then meta ->> 'phone' end, ''), '[^0-9+]', '', 'g');
    insert into public.customers (id, email, name, phone)
    values (new.id, coalesce(new.email, ''), left(owner, 80), left(phone, 20))
    on conflict (id) do nothing;
    return new;
  end if;

  store := btrim(regexp_replace(coalesce(case when jsonb_typeof(meta -> 'store_name') = 'string'
                                              then meta ->> 'store_name' end, ''), '[[:cntrl:]]', '', 'g'));
  if char_length(store) < 2 then
    store := 'متجري';
  end if;
  owner := btrim(regexp_replace(coalesce(case when jsonb_typeof(meta -> 'owner_name') = 'string'
                                              then meta ->> 'owner_name' end, ''), '[[:cntrl:]]', '', 'g'));
  phone := regexp_replace(coalesce(case when jsonb_typeof(meta -> 'phone') = 'string'
                                        then meta ->> 'phone' end, ''), '[^0-9+]', '', 'g');

  insert into public.sellers (id, email, store_name, owner_name, phone, whatsapp)
  values (new.id, coalesce(new.email, ''), left(store, 80), left(owner, 80), left(phone, 20), left(phone, 20))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Orders: source, review state, customer link
-- ---------------------------------------------------------------------------
alter table public.orders add column if not exists source text not null default 'manual';
alter table public.orders add column if not exists review_status text not null default 'accepted';
alter table public.orders add column if not exists customer_user_id uuid references auth.users (id) on delete set null;
alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check check (source in ('manual', 'storefront'));
alter table public.orders drop constraint if exists orders_review_status_check;
alter table public.orders add constraint orders_review_status_check check (review_status in ('pending', 'accepted', 'rejected'));
alter table public.orders drop constraint if exists orders_manual_is_accepted;
alter table public.orders add constraint orders_manual_is_accepted check (source = 'storefront' or (review_status = 'accepted' and customer_user_id is null));
create index if not exists orders_customer_idx on public.orders (customer_user_id, created_at desc) where customer_user_id is not null;
create index if not exists orders_pending_idx on public.orders (seller_id) where review_status = 'pending';
-- (no grants on the new order columns: only the database functions below set them)

-- Quota counts only accepted orders. Pending and rejected store orders never use it.
create or replace function public.orders_before_insert() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  seller_status text;
  used integer;
  limit_count integer;
begin
  select status into seller_status from public.sellers where id = new.seller_id;
  if seller_status is null then raise exception 'seller_not_found'; end if;
  if seller_status <> 'active' then raise exception 'seller_suspended'; end if;
  if coalesce((select (value ->> 'maintenanceMode')::boolean
                 from public.platform_settings where key = 'platform'), false) then
    raise exception 'maintenance_mode';
  end if;

  if new.review_status = 'accepted' then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(new.seller_id::text));
    limit_count := public.free_plan_limit();
    select count(*) into used from public.orders
     where seller_id = new.seller_id and review_status = 'accepted'
       and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
       and status not in ('cancelled', 'returned');
    if new.status not in ('cancelled', 'returned') and used >= limit_count then
      raise exception 'free_plan_limit_reached';
    end if;
  end if;

  new.public_id := encode(gen_random_bytes(24), 'hex');
  return new;
end;
$$;

create or replace function public.orders_before_reopen() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  used integer;
begin
  if old.review_status = 'accepted' and old.status in ('cancelled', 'returned') and new.status not in ('cancelled', 'returned')
     and old.created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(new.seller_id::text));
    select count(*) into used from public.orders
     where seller_id = new.seller_id and id <> new.id and review_status = 'accepted'
       and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
       and status not in ('cancelled', 'returned');
    if used >= public.free_plan_limit() then raise exception 'free_plan_limit_reached'; end if;
  end if;
  return new;
end;
$$;

-- Review state is changed only by review_order(). Status of a pending or rejected order is frozen,
-- and source / customer link / review state can never be edited directly.
create or replace function public.orders_guard_review() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  via_review boolean := coalesce(current_setting('orderly.review', true), 'off') = 'on';
begin
  -- seller_id is already protected by the older seller_id_is_immutable trigger
  if new.source is distinct from old.source or new.customer_user_id is distinct from old.customer_user_id then
    raise exception 'order_field_locked';
  end if;
  if new.review_status is distinct from old.review_status and not via_review then
    raise exception 'order_field_locked';
  end if;
  if old.review_status <> 'accepted' and new.status is distinct from old.status and not via_review then
    raise exception 'order_pending_review';
  end if;
  return new;
end;
$$;
drop trigger if exists orders_guard_review_trigger on public.orders;
create trigger orders_guard_review_trigger before update on public.orders
for each row execute function public.orders_guard_review();

-- Accept or reject a store order. The seller must own it and it must still be pending.
create or replace function public.review_order(p_order_id uuid, p_decision text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders%rowtype;
  used integer;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_decision not in ('accept', 'reject') then raise exception 'invalid_decision'; end if;
  select * into o from public.orders where id = p_order_id and seller_id = auth.uid() for update;
  if not found or o.review_status <> 'pending' then raise exception 'order_not_found'; end if;

  perform set_config('orderly.review', 'on', true);
  if p_decision = 'accept' then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(o.seller_id::text));
    select count(*) into used from public.orders
     where seller_id = o.seller_id and id <> o.id and review_status = 'accepted'
       and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
       and status not in ('cancelled', 'returned');
    if used >= public.free_plan_limit() then
      perform set_config('orderly.review', 'off', true);
      raise exception 'free_plan_limit_reached';
    end if;
    update public.orders set review_status = 'accepted', status = 'confirmed', updated_at = now() where id = o.id;
  else
    update public.orders set review_status = 'rejected', status = 'cancelled', updated_at = now() where id = o.id;
  end if;
  perform set_config('orderly.review', 'off', true);
  return o.id;
end;
$$;
revoke all on function public.review_order(uuid, text) from public, anon;
grant execute on function public.review_order(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Public store: read and submit (service role only; the server action rate-limits first)
-- ---------------------------------------------------------------------------
create or replace function public.get_public_store(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  s public.sellers%rowtype;
begin
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then return null; end if;
  select * into s from public.sellers where store_slug = p_slug;
  -- unknown, closed and suspended stores look the same: null
  if not found or not s.store_open or s.status <> 'active' then return null; end if;
  return jsonb_build_object(
    'slug', s.store_slug,
    'storeName', s.store_name,
    'currency', s.currency,
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price) order by p.created_at, p.id)
        from public.products p where p.seller_id = s.id and p.active
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.get_public_store(text) from public, anon, authenticated;
grant execute on function public.get_public_store(text) to service_role;

create or replace function public.submit_store_order(p_slug text, p_customer jsonb, p_lines jsonb, p_user uuid)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.sellers%rowtype;
  cname text; cphone text; caddr text; cnotes text;
  phone_digits text;
  line jsonb;
  pid uuid;
  qty numeric;
  prod public.products%rowtype;
  items jsonb := '[]'::jsonb;
  seen uuid[] := '{}';
  new_id uuid;
  pub text;
begin
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then raise exception 'store_not_found'; end if;
  select * into s from public.sellers where store_slug = p_slug;
  if not found or not s.store_open or s.status <> 'active' then raise exception 'store_not_found'; end if;

  if p_customer is null or jsonb_typeof(p_customer) <> 'object' then raise exception 'invalid_customer'; end if;
  cname := btrim(coalesce(p_customer ->> 'name', ''));
  cphone := btrim(coalesce(p_customer ->> 'phone', ''));
  caddr := btrim(coalesce(p_customer ->> 'address', ''));
  cnotes := btrim(coalesce(p_customer ->> 'notes', ''));
  if char_length(cname) not between 2 and 80 or cname ~ '[[:cntrl:]]' then raise exception 'invalid_customer'; end if;
  if cphone !~ '^[+0-9 -]{8,20}$' then raise exception 'invalid_customer'; end if;
  if char_length(caddr) > 300 or char_length(cnotes) > 500 then raise exception 'invalid_customer'; end if;
  -- compare phones by their last 10 digits, so 01012345678 and +20 101 234 5678 are the same phone
  phone_digits := right(regexp_replace(cphone, '[^0-9]', '', 'g'), 10);
  if char_length(regexp_replace(cphone, '[^0-9]', '', 'g')) < 8 then raise exception 'invalid_customer'; end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 20 then
    raise exception 'invalid_items';
  end if;
  for line in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(line) <> 'object' or jsonb_typeof(line -> 'product_id') is distinct from 'string'
       or jsonb_typeof(line -> 'quantity') is distinct from 'number' then
      raise exception 'invalid_items';
    end if;
    if (line ->> 'product_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'invalid_items';
    end if;
    pid := (line ->> 'product_id')::uuid;
    qty := (line -> 'quantity')::text::numeric;
    if qty <> trunc(qty) or qty < 1 or qty > 20 then raise exception 'invalid_items'; end if;
    if pid = any(seen) then raise exception 'invalid_items'; end if;
    seen := seen || pid;
    -- price and name come from the seller's own active product, never from the request
    select * into prod from public.products where id = pid and seller_id = s.id and active;
    if not found then raise exception 'invalid_items'; end if;
    items := items || jsonb_build_array(jsonb_build_object('name', prod.name, 'quantity', qty::int, 'price', prod.price));
  end loop;
  perform public.validate_order_items(items);

  -- fake-order guards, serialised per store so parallel requests cannot slip past the counts
  perform pg_advisory_xact_lock(hashtext('orderly:store'), hashtext(s.id::text));
  if (select count(*) from public.orders where seller_id = s.id and review_status = 'pending') >= 50 then
    raise exception 'store_busy';
  end if;
  if (select count(*) from public.orders where seller_id = s.id and source = 'storefront' and review_status = 'pending'
         and right(regexp_replace(customer_phone, '[^0-9]', '', 'g'), 10) = phone_digits) >= 3 then
    raise exception 'too_many_pending_for_phone';
  end if;
  if (select count(*) from public.orders where seller_id = s.id and source = 'storefront'
         and created_at > now() - interval '24 hours'
         and right(regexp_replace(customer_phone, '[^0-9]', '', 'g'), 10) = phone_digits) >= 10 then
    raise exception 'phone_daily_limit';
  end if;

  insert into public.orders (seller_id, customer_name, customer_phone, customer_address, channel, notes,
                             payment_method, payment_status, delivery_status, status,
                             source, review_status, customer_user_id)
  values (s.id, cname, cphone, nullif(caddr, ''), 'other', nullif(cnotes, ''),
          'cash', 'unpaid', 'pending', 'new', 'storefront', 'pending', p_user)
  returning id, public_id into new_id, pub;

  insert into public.order_items (order_id, name, quantity, price, position)
  select new_id, e.value ->> 'name', (e.value ->> 'quantity')::integer, (e.value ->> 'price')::numeric, (e.ord - 1)::integer
    from jsonb_array_elements(items) with ordinality as e(value, ord);
  return pub;
end;
$$;
revoke all on function public.submit_store_order(text, jsonb, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.submit_store_order(text, jsonb, jsonb, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Customer: own orders, short allowlist of fields
-- ---------------------------------------------------------------------------
create or replace function public.customer_orders() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not exists (select 1 from public.customers where id = auth.uid()) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'publicId', o.public_id,
      'storeName', s.store_name,
      'status', o.status,
      'reviewStatus', o.review_status,
      'deliveryStatus', o.delivery_status,
      'paymentStatus', o.payment_status,
      'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity) order by i.position)
                           from public.order_items i where i.order_id = o.id), '[]'::jsonb),
      'total', o.total,
      'currency', s.currency,
      'createdAt', o.created_at) order by o.created_at desc)
    from (select * from public.orders where customer_user_id = auth.uid() order by created_at desc limit 200) o
    join public.sellers s on s.id = o.seller_id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.customer_orders() from public, anon;
grant execute on function public.customer_orders() to authenticated;

-- Public tracking also tells the customer whether the seller accepted the order.
create or replace function public.get_public_order(p_public_id text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  o public.orders%rowtype;
  s public.sellers%rowtype;
begin
  if p_public_id is null or p_public_id !~ '^[a-f0-9]{48}$' then return null; end if;
  select * into o from public.orders where public_id = p_public_id;
  if not found then return null; end if;
  select * into s from public.sellers where id = o.seller_id;
  if not found or s.status <> 'active' then return null; end if;
  return jsonb_build_object(
    'publicId', o.public_id,
    'storeName', s.store_name,
    'storePhone', case when s.show_contact_on_tracking then nullif(coalesce(nullif(s.whatsapp, ''), s.phone), '') end,
    'customerName', public.mask_customer_name(o.customer_name),
    'status', o.status,
    'reviewStatus', o.review_status,
    'deliveryStatus', o.delivery_status,
    'paymentStatus', o.payment_status,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity) order by i.position)
                         from public.order_items i where i.order_id = o.id), '[]'::jsonb),
    'total', o.total,
    'currency', s.currency,
    'createdAt', o.created_at,
    'updatedAt', o.updated_at
  );
end;
$$;
revoke all on function public.get_public_order(text) from public, anon, authenticated;
grant execute on function public.get_public_order(text) to service_role;

-- The admin sellers/stats functions are unchanged. Order counts there include pending store orders.
