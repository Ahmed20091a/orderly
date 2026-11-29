-- 0008: store pricing settings, abandoned checkouts, and priced storefront orders.
--
-- Delivery prices, the quantity offer, coupons and payment options live in one row per seller.
-- A storefront order now stores where it goes, the delivery price, the discount and the coupon used,
-- and the order total follows items + delivery - discount inside the database.
-- Coupon codes are never sent to the public page: the server action answers only with the quote.

-- ---------------------------------------------------------------------------
-- 1. Orders: delivery and discount columns (written only by submit_store_order)
-- ---------------------------------------------------------------------------
alter table public.orders add column if not exists governorate text
  check (governorate is null or char_length(governorate) <= 40);
alter table public.orders add column if not exists shipping_fee numeric(12, 2) not null default 0
  check (shipping_fee >= 0 and shipping_fee <= 5000);
alter table public.orders add column if not exists discount numeric(12, 2) not null default 0
  check (discount >= 0 and discount <= 100000000);
alter table public.orders add column if not exists coupon_code text
  check (coupon_code is null or char_length(coupon_code) <= 40);

create or replace function public.recalculate_order_total() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  target uuid := coalesce(new.order_id, old.order_id);
  items_total numeric;
  new_total numeric;
begin
  select coalesce(sum(i.quantity::numeric * i.price), 0) into items_total
    from public.order_items i where i.order_id = target;
  select greatest(items_total + o.shipping_fee - o.discount, 0) into new_total
    from public.orders o where o.id = target;
  if new_total is null then return null; end if;
  if new_total > public.max_order_total() then
    raise exception 'order_total_too_large';
  end if;
  update public.orders o set total = new_total where o.id = target;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Store settings (one row per seller)
-- ---------------------------------------------------------------------------
create table if not exists public.store_configs (
  seller_id uuid primary key references public.sellers (id) on delete cascade,
  config jsonb not null default '{}'::jsonb
    check (jsonb_typeof(config) = 'object' and octet_length(config::text) <= 20000),
  updated_at timestamptz not null default now()
);
alter table public.store_configs enable row level security;

drop policy if exists store_configs_select_own on public.store_configs;
create policy store_configs_select_own on public.store_configs for select to authenticated using (seller_id = auth.uid());
drop policy if exists store_configs_insert_own on public.store_configs;
create policy store_configs_insert_own on public.store_configs for insert to authenticated
  with check (seller_id = auth.uid() and exists (select 1 from public.sellers s where s.id = auth.uid() and s.status = 'active'));
drop policy if exists store_configs_update_own on public.store_configs;
create policy store_configs_update_own on public.store_configs for update to authenticated
  using (seller_id = auth.uid())
  with check (seller_id = auth.uid() and exists (select 1 from public.sellers s where s.id = auth.uid() and s.status = 'active'));

revoke all on public.store_configs from anon, authenticated;
grant select on public.store_configs to authenticated;
grant insert (seller_id, config) on public.store_configs to authenticated;
grant update (config) on public.store_configs to authenticated;
grant all on public.store_configs to service_role;

create or replace function public.store_configs_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists store_configs_touch_trg on public.store_configs;
create trigger store_configs_touch_trg before update on public.store_configs
for each row execute function public.store_configs_touch();

-- ---------------------------------------------------------------------------
-- 3. Abandoned checkouts (written by the server after a rate limit, read by the seller)
-- ---------------------------------------------------------------------------
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.sellers (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 80),
  phone text not null check (phone ~ '^[+0-9 -]{8,20}$'),
  phone_key text not null,
  items_count integer not null check (items_count between 1 and 200),
  total numeric(12, 2) not null check (total >= 0 and total <= 100000000),
  created_at timestamptz not null default now(),
  unique (seller_id, phone_key)
);
create index if not exists leads_seller_idx on public.leads (seller_id, created_at desc);
alter table public.leads enable row level security;

drop policy if exists leads_select_own on public.leads;
create policy leads_select_own on public.leads for select to authenticated using (seller_id = auth.uid());
drop policy if exists leads_delete_own on public.leads;
create policy leads_delete_own on public.leads for delete to authenticated using (seller_id = auth.uid());

revoke all on public.leads from anon, authenticated;
grant select, delete on public.leads to authenticated;
grant all on public.leads to service_role;

-- ---------------------------------------------------------------------------
-- 4. Public store: data for a quote, and lead capture (service role only)
-- ---------------------------------------------------------------------------
create or replace function public.get_quote_data(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  s public.sellers%rowtype;
begin
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then return null; end if;
  select * into s from public.sellers where store_slug = p_slug;
  if not found or not s.store_open or s.status <> 'active' then return null; end if;
  return jsonb_build_object(
    'seller', s.id,
    'config', coalesce((select c.config from public.store_configs c where c.seller_id = s.id), '{}'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'price', p.price))
        from public.products p where p.seller_id = s.id and p.active
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.get_quote_data(text) from public, anon, authenticated;
grant execute on function public.get_quote_data(text) to service_role;

create or replace function public.capture_lead(p_slug text, p_name text, p_phone text, p_lines jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.sellers%rowtype;
  digits text;
  cnt integer := 0;
  tot numeric := 0;
  line jsonb;
  prod public.products%rowtype;
  qty numeric;
begin
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then return; end if;
  select * into s from public.sellers where store_slug = p_slug;
  if not found or not s.store_open or s.status <> 'active' then return; end if;
  p_name := btrim(coalesce(p_name, ''));
  p_phone := btrim(coalesce(p_phone, ''));
  if char_length(p_name) not between 2 and 80 or p_name ~ '[[:cntrl:]]' then return; end if;
  if p_phone !~ '^[+0-9 -]{8,20}$' then return; end if;
  digits := regexp_replace(p_phone, '[^0-9]', '', 'g');
  if char_length(digits) < 8 then return; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 20 then return; end if;
  for line in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(line) <> 'object' or jsonb_typeof(line -> 'product_id') is distinct from 'string'
       or jsonb_typeof(line -> 'quantity') is distinct from 'number' then return; end if;
    if (line ->> 'product_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return; end if;
    qty := (line -> 'quantity')::text::numeric;
    if qty <> trunc(qty) or qty < 1 or qty > 20 then return; end if;
    select * into prod from public.products where id = (line ->> 'product_id')::uuid and seller_id = s.id and active;
    if not found then return; end if;
    cnt := cnt + qty::integer;
    tot := tot + qty * prod.price;
  end loop;
  if tot > 100000000 then return; end if;

  perform pg_advisory_xact_lock(hashtext('orderly:leads'), hashtext(s.id::text));
  insert into public.leads (seller_id, name, phone, phone_key, items_count, total)
  values (s.id, p_name, p_phone, right(digits, 10), cnt, tot)
  on conflict (seller_id, phone_key) do update
    set name = excluded.name, phone = excluded.phone, items_count = excluded.items_count,
        total = excluded.total, created_at = now();
  -- keep at most 200 per seller: drop the oldest
  delete from public.leads l where l.seller_id = s.id and l.id in (
    select id from public.leads where seller_id = s.id order by created_at desc offset 200
  );
end;
$$;
revoke all on function public.capture_lead(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.capture_lead(text, text, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Priced storefront orders (replaces the four-argument version)
-- ---------------------------------------------------------------------------
drop function if exists public.submit_store_order(text, jsonb, jsonb, uuid);
create or replace function public.submit_store_order(p_slug text, p_customer jsonb, p_lines jsonb, p_user uuid, p_pricing jsonb default null)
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
  pr_gov text := null;
  pr_ship numeric := 0;
  pr_disc numeric := 0;
  pr_code text := null;
  pr_pay text := 'cash';
  items_sum numeric := 0;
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

  -- pricing comes from the server action (which computed it from this store's own settings), never from the browser
  if p_pricing is not null then
    if jsonb_typeof(p_pricing) <> 'object' then raise exception 'invalid_pricing'; end if;
    select coalesce(sum((e.value ->> 'quantity')::numeric * (e.value ->> 'price')::numeric), 0) into items_sum
      from jsonb_array_elements(items) as e(value);
    pr_gov := nullif(btrim(coalesce(p_pricing ->> 'governorate', '')), '');
    pr_code := nullif(btrim(coalesce(p_pricing ->> 'coupon', '')), '');
    pr_pay := coalesce(nullif(p_pricing ->> 'payment', ''), 'cash');
    if pr_gov is not null and char_length(pr_gov) > 40 then raise exception 'invalid_pricing'; end if;
    if pr_code is not null and char_length(pr_code) > 40 then raise exception 'invalid_pricing'; end if;
    if pr_pay not in ('cash', 'instapay', 'vodafone_cash') then raise exception 'invalid_pricing'; end if;
    if jsonb_typeof(p_pricing -> 'shipping') is distinct from 'number' or jsonb_typeof(p_pricing -> 'discount') is distinct from 'number' then
      raise exception 'invalid_pricing';
    end if;
    pr_ship := (p_pricing -> 'shipping')::text::numeric;
    pr_disc := (p_pricing -> 'discount')::text::numeric;
    if pr_ship < 0 or pr_ship > 5000 or pr_disc < 0 or pr_disc > items_sum then raise exception 'invalid_pricing'; end if;
    if pr_ship <> round(pr_ship, 2) or pr_disc <> round(pr_disc, 2) then raise exception 'invalid_pricing'; end if;
  end if;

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
                             source, review_status, customer_user_id, governorate, shipping_fee, discount, coupon_code)
  values (s.id, cname, cphone, nullif(caddr, ''), 'other', nullif(cnotes, ''),
          pr_pay, 'unpaid', 'pending', 'new', 'storefront', 'pending', p_user, pr_gov, pr_ship, pr_disc, pr_code)
  returning id, public_id into new_id, pub;

  insert into public.order_items (order_id, name, quantity, price, position)
  select new_id, e.value ->> 'name', (e.value ->> 'quantity')::integer, (e.value ->> 'price')::numeric, (e.ord - 1)::integer
    from jsonb_array_elements(items) with ordinality as e(value, ord);
  return pub;
end;
$$;
revoke all on function public.submit_store_order(text, jsonb, jsonb, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.submit_store_order(text, jsonb, jsonb, uuid, jsonb) to service_role;
