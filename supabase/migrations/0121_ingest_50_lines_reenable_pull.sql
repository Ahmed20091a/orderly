-- 0121 Shopify pull review fixes.
-- H-01: ingest_platform_order accepted at most 20 line items while the Shopify mapper accepts up to 50, so orders with 21-50 lines were
--       rejected by the database and then skipped over by the cursor. The ingest limit is raised to 50 (validate_order_items already allows 100).
-- Medium: reconnecting a store whose pull-only connection row was disabled left it disabled forever (insert ... do nothing), so the pull found no
--       enabled connection. A pull-only row (no webhook secret) is re-enabled on reconnect. A real webhook connection that was disabled is not
--       silently re-enabled: the save fails with connection_disabled so the seller is told.
-- Both-direction safe: same signatures and grants; only a limit widens and one re-enable rule is added. Rollback: re-apply 0033 save_platform_pull and change 50 back to 20 in ingest.
CREATE OR REPLACE FUNCTION public.ingest_platform_order(p_token text, p_platform text, p_external_id text, p_customer jsonb, p_items jsonb, p_shipping numeric, p_discount numeric)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then return 'invalid'; end if;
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
end $function$
;
revoke all on function public.ingest_platform_order(text, text, text, jsonb, jsonb, numeric, numeric) from public, anon, authenticated;
grant execute on function public.ingest_platform_order(text, text, text, jsonb, jsonb, numeric, numeric) to service_role;

create or replace function public.save_platform_pull(p_seller uuid, p_platform text, p_host text, p_sealed text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c public.platform_connections%rowtype;
begin
  if p_platform <> 'shopify' or not exists (select 1 from public.sellers s where s.id = p_seller and s.status = 'active') then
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
end $$;

revoke all on function public.save_platform_pull(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.save_platform_pull(uuid, text, text, text) to service_role;
