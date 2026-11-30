-- 0031 store platform connections: a merchant connects Shopify, WooCommerce or EasyOrders and the orders arrive by webhook.
-- Additive. Rollback (manual): drop table public.platform_events; drop table public.platform_connections; drop the four functions below.
-- The merchant's secret is stored sealed (AES-GCM, same key as the payment gateways) and is only ever read on the server.

create table if not exists public.platform_connections (
  seller_id uuid not null references public.sellers (id) on delete cascade,
  platform text not null check (platform in ('shopify', 'woocommerce', 'easyorders')),
  token text not null unique check (token ~ '^[0-9a-f]{32}$'),
  sealed text not null check (char_length(sealed) between 20 and 2000),
  enabled boolean not null default true,
  last_event_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (seller_id, platform)
);
create table if not exists public.platform_events (
  seller_id uuid not null,
  platform text not null,
  external_id text not null check (char_length(external_id) between 1 and 64),
  order_id uuid references public.orders (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (seller_id, platform, external_id)
);
create index if not exists platform_events_recent_idx on public.platform_events (seller_id, created_at desc);
alter table public.platform_connections enable row level security;
alter table public.platform_events enable row level security;
revoke all on public.platform_connections from public, anon, authenticated;
revoke all on public.platform_events from public, anon, authenticated;

-- the merchant sees the connection state (never the secret)
create or replace function public.list_platform_connections()
returns table (platform text, token text, enabled boolean, last_event_at timestamptz)
language sql security definer set search_path = public, pg_temp stable as $$
  select c.platform, c.token, c.enabled, c.last_event_at from public.platform_connections c where c.seller_id = auth.uid() and auth.uid() is not null;
$$;
create or replace function public.remove_platform_connection(p_platform text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not exists (select 1 from public.sellers s where s.id = auth.uid()) then raise exception 'not_a_seller' using errcode = '42501'; end if;
  delete from public.platform_connections where seller_id = auth.uid() and platform = p_platform;
end $$;

-- saving needs the sealed secret, so only the server (service role) calls it, after checking who the user is
create or replace function public.save_platform_connection(p_seller uuid, p_platform text, p_token text, p_sealed text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_platform not in ('shopify', 'woocommerce', 'easyorders') or not exists (select 1 from public.sellers s where s.id = p_seller and s.status = 'active') then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  insert into public.platform_connections (seller_id, platform, token, sealed) values (p_seller, p_platform, p_token, p_sealed)
  on conflict (seller_id, platform) do update set token = excluded.token, sealed = excluded.sealed, enabled = true;
end $$;

create or replace function public.get_platform_connection(p_token text, p_platform text)
returns jsonb language sql security definer set search_path = public, pg_temp stable as $$
  select jsonb_build_object('seller_id', c.seller_id, 'sealed', c.sealed)
    from public.platform_connections c join public.sellers s on s.id = c.seller_id
   where c.token = p_token and c.platform = p_platform and c.enabled and s.status = 'active';
$$;

-- one incoming order. Duplicates (the platform retries) return 'duplicate'. At most 300 per store per day.
create or replace function public.ingest_platform_order(p_token text, p_platform text, p_external_id text, p_customer jsonb, p_items jsonb, p_shipping numeric, p_discount numeric)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.platform_connections%rowtype;
  cname text; cphone text; caddr text;
  items jsonb := '[]'::jsonb;
  line jsonb; qty numeric; price numeric; nm text;
  new_id uuid; items_sum numeric;
begin
  select * into c from public.platform_connections where token = p_token and platform = p_platform and enabled;
  if not found then return 'unknown'; end if;
  if p_external_id is null or char_length(p_external_id) not between 1 and 64 then return 'invalid'; end if;
  perform pg_advisory_xact_lock(hashtext('orderly:platform'), hashtext(c.seller_id::text));
  if exists (select 1 from public.platform_events where seller_id = c.seller_id and platform = p_platform and external_id = p_external_id) then return 'duplicate'; end if;
  if (select count(*) from public.platform_events where seller_id = c.seller_id and created_at > now() - interval '24 hours') >= 300 then return 'limit'; end if;

  if p_customer is null or jsonb_typeof(p_customer) <> 'object' then return 'invalid'; end if;
  cname := left(btrim(regexp_replace(coalesce(p_customer ->> 'name', ''), '[[:cntrl:]]+', ' ', 'g')), 80);
  cphone := left(btrim(regexp_replace(coalesce(p_customer ->> 'phone', ''), '[^0-9+ -]', '', 'g')), 20);
  caddr := left(btrim(regexp_replace(coalesce(p_customer ->> 'address', ''), '[[:cntrl:]]+', ' ', 'g')), 300);
  if char_length(cname) < 2 then cname := 'عميل ' || upper(p_platform); end if;
  if cphone !~ '^[+0-9 -]{8,20}$' then return 'invalid'; end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 20 then return 'invalid'; end if;
  for line in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(line) <> 'object' or jsonb_typeof(line -> 'quantity') is distinct from 'number' or jsonb_typeof(line -> 'price') is distinct from 'number' then return 'invalid'; end if;
    qty := (line -> 'quantity')::text::numeric;
    price := (line -> 'price')::text::numeric;
    nm := left(btrim(regexp_replace(coalesce(line ->> 'name', ''), '[[:cntrl:]]+', ' ', 'g')), 120);
    if qty <> trunc(qty) or qty < 1 or qty > 1000 or price < 0 or price > 1000000 or price <> round(price, 2) or char_length(nm) < 1 then return 'invalid'; end if;
    items := items || jsonb_build_array(jsonb_build_object('name', nm, 'quantity', qty::int, 'price', price));
  end loop;
  perform public.validate_order_items(items);
  select coalesce(sum((e.value ->> 'quantity')::numeric * (e.value ->> 'price')::numeric), 0) into items_sum from jsonb_array_elements(items) as e(value);
  if p_shipping is null or p_shipping < 0 or p_shipping > 5000 or p_shipping <> round(p_shipping, 2) then return 'invalid'; end if;
  if p_discount is null or p_discount < 0 or p_discount > items_sum or p_discount <> round(p_discount, 2) then return 'invalid'; end if;

  insert into public.orders (seller_id, customer_name, customer_phone, customer_address, channel, notes, payment_method, payment_status, delivery_status, status,
                             source, review_status, shipping_fee, discount)
  values (c.seller_id, cname, cphone, nullif(caddr, ''), 'other', left('من ' || p_platform || ' - رقم ' || p_external_id, 500), 'cash', 'unpaid', 'pending', 'new',
          'manual', 'accepted', p_shipping, p_discount)
  returning id into new_id;
  insert into public.order_items (order_id, name, quantity, price, position)
  select new_id, e.value ->> 'name', (e.value ->> 'quantity')::integer, (e.value ->> 'price')::numeric, (e.ord - 1)::integer
    from jsonb_array_elements(items) with ordinality as e(value, ord);
  insert into public.platform_events (seller_id, platform, external_id, order_id) values (c.seller_id, p_platform, p_external_id, new_id);
  update public.platform_connections set last_event_at = now() where seller_id = c.seller_id and platform = p_platform;
  return 'created';
end $$;

revoke all on function public.list_platform_connections() from public, anon;
revoke all on function public.remove_platform_connection(text) from public, anon;
revoke all on function public.save_platform_connection(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.get_platform_connection(text, text) from public, anon, authenticated;
revoke all on function public.ingest_platform_order(text, text, text, jsonb, jsonb, numeric, numeric) from public, anon, authenticated;
grant execute on function public.list_platform_connections() to authenticated;
grant execute on function public.remove_platform_connection(text) to authenticated;
grant execute on function public.save_platform_connection(uuid, text, text, text) to service_role;
grant execute on function public.get_platform_connection(text, text) to service_role;
grant execute on function public.ingest_platform_order(text, text, text, jsonb, jsonb, numeric, numeric) to service_role;

-- events older than 120 days are removed by the daily job (duplicates after that are not a concern)
create or replace function public.purge_platform_events() returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare n int; begin delete from public.platform_events where created_at < now() - interval '120 days'; get diagnostics n = row_count; return n; end $$;
revoke all on function public.purge_platform_events() from public, anon, authenticated;
grant execute on function public.purge_platform_events() to service_role;
