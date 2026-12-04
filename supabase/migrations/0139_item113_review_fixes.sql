-- 0139: Shopify item 11.3 review fixes (ChatGPT findings 1-7).
--   * Seller-status checks now lock the seller row (FOR UPDATE) in the four mutating paths,
--     so an admin suspension UPDATE serializes with the protected operation instead of racing it.
--   * save_platform_pull validates the host strictly (no silent normalization): canonical
--     IPs, localhost, other domains and look-alike suffixes are rejected (defense in depth behind
--     the worker, which already applies the same regex plus redirect:"error").
--   * NULL inputs are rejected explicitly (NULL comparisons used to slip past the IF).
--   * capture_lead: JSON checks are separate statements (no reliance on Boolean evaluation order),
--     and a lead whose total quantity exceeds 200 units is rejected instead of silently truncated.
--   * list_open_products: explicit E-string escaping plus an explicit ESCAPE clause for ILIKE.
-- No new objects are created; CREATE OR REPLACE preserves existing grants. Rollback: re-apply the
-- function bodies from 0136/0033/0008/0018 (previous definitions).

create or replace function public.capture_lead(p_slug text, p_name text, p_phone text, p_lines jsonb)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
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
  -- lock the seller row: a concurrent admin suspension UPDATE blocks until this transaction ends
  select * into s from public.sellers where store_slug = p_slug for update;
  if not found or not s.store_open or s.status <> 'active' then return; end if;
  p_name := btrim(coalesce(p_name, ''));
  p_phone := btrim(coalesce(p_phone, ''));
  if char_length(p_name) not between 2 and 80 or p_name ~ '[[:cntrl:]]' then return; end if;
  if p_phone !~ '^[+0-9 -]{8,20}$' then return; end if;
  digits := regexp_replace(p_phone, '[^0-9]', '', 'g');
  if char_length(digits) < 8 then return; end if;
  -- separate checks: PostgreSQL does not guarantee left-to-right Boolean evaluation
  if p_lines is null then return; end if;
  if jsonb_typeof(p_lines) <> 'array' then return; end if;
  if jsonb_array_length(p_lines) not between 1 and 20 then return; end if;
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
  if cnt > 200 then return; end if; -- reject, never silently truncate the unit count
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
$function$;

create or replace function public.save_platform_connection(p_seller uuid, p_platform text, p_token text, p_sealed text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare v_id uuid;
begin
  -- explicit NULL rejection: a NULL comparison evaluates to NULL and would skip the IF
  if p_seller is null or p_platform is null
     or p_platform not in ('shopify', 'woocommerce', 'easyorders') then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  -- tokens are app-generated: exactly 32 lowercase hex characters
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  if p_sealed is null or char_length(p_sealed) not between 16 and 4000 then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  -- lock the seller row while the status is checked and the write happens
  select s.id into v_id from public.sellers s where s.id = p_seller and s.status = 'active' for update;
  if not found then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  insert into public.platform_connections (seller_id, platform, token, sealed) values (p_seller, p_platform, p_token, p_sealed)
  on conflict (seller_id, platform) do update set token = excluded.token, sealed = excluded.sealed, enabled = true;
end
$function$;

create or replace function public.save_platform_pull(p_seller uuid, p_platform text, p_host text, p_sealed text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare c public.platform_connections%rowtype;
        v_id uuid;
begin
  if p_seller is null or p_platform is distinct from 'shopify' then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  if p_sealed is null or char_length(p_sealed) not between 16 and 4000 then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  -- canonical Shopify store hostnames only, validated as-is: no silent normalization here
  -- (the app layer normalizes pasted input before calling). No IPs, no localhost, no other
  -- domains, no look-alike suffixes, no leading/trailing-hyphen labels, no uppercase.
  if p_host is null or p_host !~ '^[a-z0-9](?:[a-z0-9-]{0,59}[a-z0-9])?\.myshopify\.com$' then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  -- lock the seller row while the status is checked and the write happens
  select s.id into v_id from public.sellers s where s.id = p_seller and s.status = 'active' for update;
  if not found then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  insert into public.platform_connections (seller_id, platform, token, sealed)
  values (p_seller, p_platform, replace(gen_random_uuid()::text, '-', ''), 'pull-only-no-webhook-secret-set')
  on conflict (seller_id, platform) do nothing;
  select * into c from public.platform_connections where seller_id = p_seller and platform = p_platform;
  if not c.enabled then
    if c.sealed = 'pull-only-no-webhook-secret-set' then
      update public.platform_connections set enabled = true where seller_id = p_seller and platform = p_platform;
    else
      raise exception 'connection_disabled' using errcode = '22023';
    end if;
  end if;
  insert into public.platform_pull (seller_id, platform, host, sealed) values (p_seller, p_platform, p_host, p_sealed)
  on conflict (seller_id, platform) do update
    set host = excluded.host,
        sealed = excluded.sealed,
        since = case when lower(public.platform_pull.host) = lower(excluded.host) then public.platform_pull.since else now() end,
        since_id = case when lower(public.platform_pull.host) = lower(excluded.host) then public.platform_pull.since_id else 0 end,
        last_status = null;
end
$function$;

create or replace function public.orders_before_insert()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  seller_status text;
  used integer;
  limit_count integer;
begin
  -- lock the seller row: a concurrent admin suspension UPDATE blocks until this order transaction ends
  select status into seller_status from public.sellers where id = new.seller_id for update;
  if seller_status is null then raise exception 'seller_not_found'; end if;
  if seller_status = 'pending' then raise exception 'seller_pending'; end if;
  if seller_status <> 'active' then raise exception 'seller_suspended'; end if;
  if coalesce((select (value ->> 'maintenanceMode')::boolean
                 from public.platform_settings where key = 'platform'), false) then
    raise exception 'maintenance_mode';
  end if;

  if new.review_status = 'accepted' and new.replacement_of is null then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(new.seller_id::text));
    limit_count := public.seller_monthly_order_limit(new.seller_id);
    select count(*) into used from public.orders
     where seller_id = new.seller_id and review_status = 'accepted'
       and replacement_of is null
       and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
       and status not in ('cancelled', 'returned');
    if new.status not in ('cancelled', 'returned') and used >= limit_count then
      raise exception 'free_plan_limit_reached';
    end if;
  end if;

  new.public_id := encode(gen_random_bytes(24), 'hex');
  return new;
end;
$function$;

create or replace function public.list_open_products(p_q text default null::text, p_limit integer default 48)
returns jsonb
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', r.name, 'price', r.price, 'currency', r.currency,
           'storeSlug', r.store_slug, 'storeName', r.store_name) order by r.created_at desc), '[]'::jsonb)
  from (
    select p.name, p.price, sl.currency, sl.store_slug, sl.store_name, p.created_at
      from public.products p
      join public.sellers sl on sl.id = p.seller_id
     where p.active and sl.store_open and sl.status = 'active' and sl.store_slug is not null
       and (nullif(btrim(p_q), '') is null
            or p.name ilike '%' || replace(replace(replace(btrim(p_q), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' escape E'\\'
            or sl.store_name ilike '%' || replace(replace(replace(btrim(p_q), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' escape E'\\')
     order by p.created_at desc
     limit least(greatest(coalesce(p_limit, 48), 1), 60)
  ) r;
$function$;

insert into public.schema_migrations (version, name) values
  ('0139', 'item113_review_fixes')
on conflict (version) do nothing;
