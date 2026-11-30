-- 0036: review round on pack 4. Double payment kept as a refund record, search_path on 3 functions, review_order null decision,
-- order item move recalculates both orders, leads count cap, buyer account and shipping checked inside submit_store_order.

alter table public.order_payments drop constraint if exists order_payments_outcome_check;
alter table public.order_payments add constraint order_payments_outcome_check check (outcome in ('paid', 'amount_mismatch', 'failed', 'order_closed', 'duplicate_paid'));
CREATE OR REPLACE FUNCTION public.record_gateway_payment(p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  o public.orders%rowtype;
  expected bigint;
  n int;
begin
  if p_ref_prefix is null or p_ref_prefix !~ '^[0-9a-f]{32}$' or p_txn is null or btrim(p_txn) = '' or char_length(p_txn) > 64 then
    return 'invalid';
  end if;
  select count(*) into n from public.orders where seller_id = p_seller and source = 'storefront' and left(public_id, 32) = p_ref_prefix;
  if n <> 1 then return 'unknown_order'; end if;
  select * into o from public.orders where seller_id = p_seller and left(public_id, 32) = p_ref_prefix for update;
  expected := round(o.total * 100)::bigint;
  if exists (select 1 from public.order_payments where gateway = p_gateway and provider_txn = p_txn) then
    return 'duplicate';
  end if;
  if not p_success then
    insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
    values (o.id, o.seller_id, p_gateway, p_txn, coalesce(p_amount_cents, 0), 'failed');
    return 'failed';
  end if;
  -- money arrived for an order the seller already rejected, cancelled or returned: keep a record for a refund, never flip it to paid
  if o.review_status = 'rejected' or o.status in ('cancelled', 'returned') then
    insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
    values (o.id, o.seller_id, p_gateway, p_txn, coalesce(p_amount_cents, 0), 'order_closed');
    return 'order_closed';
  end if;
  -- a second successful payment for an order that is already paid: keep it as its own record so the seller can refund it, never as another normal payment
  if o.payment_status = 'paid' then
    insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
    values (o.id, o.seller_id, p_gateway, p_txn, coalesce(p_amount_cents, 0), 'duplicate_paid');
    return 'already_paid';
  end if;
  if p_amount_cents is distinct from expected then
    insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
    values (o.id, o.seller_id, p_gateway, p_txn, coalesce(p_amount_cents, 0), 'amount_mismatch');
    return 'amount_mismatch';
  end if;
  insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
  values (o.id, o.seller_id, p_gateway, p_txn, p_amount_cents, 'paid');
  update public.orders set payment_status = 'paid', payment_method = 'other' where id = o.id;
  return 'paid';
end;
$function$;

alter function public.purge_platform_requests() set search_path = public, pg_temp;
alter function public.request_platform(text) set search_path = public, pg_temp;
alter function public.save_source_step(text, int, boolean, boolean) set search_path = public, pg_temp;
CREATE OR REPLACE FUNCTION public.review_order(p_order_id uuid, p_decision text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  o public.orders%rowtype;
  used integer;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_decision is null or p_decision not in ('accept', 'reject') then raise exception 'invalid_decision'; end if;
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
$function$;

CREATE OR REPLACE FUNCTION public.capture_lead(p_slug text, p_name text, p_phone text, p_lines jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  values (s.id, p_name, p_phone, right(digits, 10), least(cnt, 200), tot)
  on conflict (seller_id, phone_key) do update
    set name = excluded.name, phone = excluded.phone, items_count = excluded.items_count,
        total = excluded.total, created_at = now();
  -- keep at most 200 per seller: drop the oldest
  delete from public.leads l where l.seller_id = s.id and l.id in (
    select id from public.leads where seller_id = s.id order by created_at desc offset 200
  );
end;
$function$;

create or replace function public.recalculate_order_total()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  target uuid;
  items_total numeric;
  new_total numeric;
begin
  -- an item moved to another order changes both totals
  foreach target in array array[coalesce(new.order_id, old.order_id), case when tg_op = 'UPDATE' then old.order_id end] loop
    continue when target is null;
    select coalesce(sum(i.quantity::numeric * i.price), 0) into items_total from public.order_items i where i.order_id = target;
    select greatest(items_total + o.shipping_fee - o.discount, 0) into new_total from public.orders o where o.id = target;
    continue when new_total is null;
    if new_total > public.max_order_total() then raise exception 'order_total_too_large'; end if;
    update public.orders o set total = new_total where o.id = target;
  end loop;
  return null;
end;
$$;

CREATE OR REPLACE FUNCTION public.submit_store_order(p_slug text, p_customer jsonb, p_lines jsonb, p_user uuid, p_pricing jsonb DEFAULT NULL::jsonb, p_idem text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  pr_max integer := 0;
  pr_per integer := 0;
  pr_expires timestamptz := null;
  used integer;
  prior text;
  prior_fp text;
  fp text;
  cfg jsonb;
  cp jsonb;
  cap numeric := 0;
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
    -- the coupon and the discount are checked again here against the store's own saved settings,
    -- so a wrong value from the calling code can never lower a price
    select config into cfg from public.store_configs where seller_id = s.id;
    cfg := coalesce(cfg, '{}'::jsonb);
    if jsonb_typeof(cfg -> 'qtyOffer') = 'object' and coalesce((cfg #>> '{qtyOffer,minQty}')::integer, 0) >= 2
       and (select coalesce(sum((e.value ->> 'quantity')::integer), 0) from jsonb_array_elements(items) as e(value)) >= (cfg #>> '{qtyOffer,minQty}')::integer then
      cap := floor(items_sum * coalesce((cfg #>> '{qtyOffer,percent}')::numeric, 0) / 100 * 100) / 100;
    end if;
    if pr_code is not null then
      select c.value into cp from jsonb_array_elements(case when jsonb_typeof(cfg -> 'coupons') = 'array' then cfg -> 'coupons' else '[]'::jsonb end) as c(value)
       where upper(c.value ->> 'code') = upper(pr_code) and coalesce((c.value ->> 'active')::boolean, true) limit 1;
      if cp is null then raise exception 'invalid_pricing'; end if;
      pr_max := coalesce((cp ->> 'maxUses')::integer, 0);
      pr_per := coalesce((cp ->> 'perPhone')::integer, 0);
      if coalesce(cp ->> 'expiresAt', '') ~ '^\d{4}-\d{2}-\d{2}$' then pr_expires := ((((cp ->> 'expiresAt')::date + 1)::timestamp at time zone 'Africa/Cairo') - interval '1 second'); end if;
      if pr_max < 0 or pr_max > 1000000 or pr_per < 0 or pr_per > 1000 then raise exception 'invalid_pricing'; end if;
      if items_sum - cap < coalesce((cp ->> 'minSubtotal')::numeric, 0) then raise exception 'invalid_pricing'; end if;
      if cp ->> 'kind' = 'fixed' then cap := cap + coalesce((cp ->> 'value')::numeric, 0);
      else cap := cap + floor((items_sum - cap) * coalesce((cp ->> 'value')::numeric, 0) / 100 * 100) / 100; end if;
    end if;
    if pr_disc > least(items_sum, cap) + 0.01 then raise exception 'invalid_pricing'; end if;
    -- shipping is checked against the store's own fees too: never below what the store charges for this governorate
    if pr_gov is not null then
      declare
        fee numeric := coalesce(nullif(cfg #>> array['fees', pr_gov], '')::numeric, nullif(cfg ->> 'defaultFee', '')::numeric, 0);
        free_above numeric := coalesce(nullif(cfg ->> 'freeAbove', '')::numeric, 0);
      begin
        if not (free_above > 0 and items_sum - pr_disc >= free_above) and pr_ship < fee - 0.01 then raise exception 'invalid_pricing'; end if;
      end;
    end if;
    if pr_ship <> round(pr_ship, 2) or pr_disc <> round(pr_disc, 2) then raise exception 'invalid_pricing'; end if;
  end if;

  if p_user is not null and not exists (select 1 from public.customers cu where cu.id = p_user) then raise exception 'invalid_request'; end if;
  if p_idem is not null and p_idem !~ '^[A-Za-z0-9_-]{16,64}$' then raise exception 'invalid_request'; end if;

  fp := encode(sha256(convert_to(concat_ws('|', p_slug, phone_digits, cname, caddr, cnotes, items::text, pr_gov, pr_ship::text, pr_disc::text, pr_code, pr_pay), 'UTF8')), 'hex');
  -- fake-order guards, serialised per store so parallel requests cannot slip past the counts
  perform pg_advisory_xact_lock(hashtext('orderly:store'), hashtext(s.id::text));
  -- a repeated submit with the same key (double click, retry) returns the first order instead of creating another
  if p_idem is not null then
    select o.public_id, o.idempotency_fingerprint into prior, prior_fp from public.orders o where o.seller_id = s.id and o.idempotency_key = p_idem;
    if found then
      -- same key, different content: refuse instead of silently returning the first order
      if prior_fp is not null and prior_fp is distinct from fp then raise exception 'idempotency_key_reused'; end if;
      return prior;
    end if;
  end if;
  if pr_code is not null then
    if pr_expires is not null and now() > pr_expires then raise exception 'coupon_expired'; end if;
    -- a rejected, cancelled or returned order gives its use back
    if pr_max > 0 then
      select count(*) into used from public.coupon_uses cu join public.orders o on o.id = cu.order_id
       where cu.seller_id = s.id and cu.code = pr_code and o.review_status <> 'rejected' and o.status not in ('cancelled', 'returned');
      if used >= pr_max then raise exception 'coupon_exhausted'; end if;
    end if;
    if pr_per > 0 then
      select count(*) into used from public.coupon_uses cu join public.orders o on o.id = cu.order_id
       where cu.seller_id = s.id and cu.code = pr_code and cu.phone_key = phone_digits
         and o.review_status <> 'rejected' and o.status not in ('cancelled', 'returned');
      if used >= pr_per then raise exception 'coupon_already_used'; end if;
    end if;
  end if;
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
                             source, review_status, customer_user_id, governorate, shipping_fee, discount, coupon_code, idempotency_key, idempotency_fingerprint)
  values (s.id, cname, cphone, nullif(caddr, ''), 'other', nullif(cnotes, ''),
          pr_pay, 'unpaid', 'pending', 'new', 'storefront', 'pending', p_user, pr_gov, pr_ship, pr_disc, pr_code, p_idem, case when p_idem is not null then fp end)
  returning id, public_id into new_id, pub;

  insert into public.order_items (order_id, name, quantity, price, position)
  select new_id, e.value ->> 'name', (e.value ->> 'quantity')::integer, (e.value ->> 'price')::numeric, (e.ord - 1)::integer
    from jsonb_array_elements(items) with ordinality as e(value, ord);
  if pr_code is not null then
    insert into public.coupon_uses (seller_id, code, order_id, phone_key) values (s.id, pr_code, new_id, phone_digits);
  end if;
  return pub;
end;
$function$;
