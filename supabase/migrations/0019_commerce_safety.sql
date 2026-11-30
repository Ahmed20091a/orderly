-- 0019 commerce safety: coupon limits and expiry, duplicate-submit protection, customer anonymization.
-- Additive. Rollback (manual): drop table public.coupon_uses; drop index orders_idempotency_idx;
-- alter table public.orders drop column idempotency_key; drop function public.anonymize_customer(uuid);
-- then recreate submit_store_order from 0008 and orders_guard_review from 0007.

alter table public.orders add column if not exists idempotency_key text check (idempotency_key is null or char_length(idempotency_key) between 16 and 64);
create unique index if not exists orders_idempotency_idx on public.orders (seller_id, idempotency_key) where idempotency_key is not null;

create table if not exists public.coupon_uses (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.sellers (id) on delete cascade,
  code text not null check (char_length(code) between 3 and 40),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  phone_key text not null,
  created_at timestamptz not null default now()
);
create index if not exists coupon_uses_lookup_idx on public.coupon_uses (seller_id, code);
alter table public.coupon_uses enable row level security;
revoke all on public.coupon_uses from public, anon, authenticated;

drop function if exists public.submit_store_order(text, jsonb, jsonb, uuid, jsonb);
create or replace function public.submit_store_order(p_slug text, p_customer jsonb, p_lines jsonb, p_user uuid, p_pricing jsonb default null, p_idem text default null)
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
  pr_max integer := 0;
  pr_per integer := 0;
  pr_expires timestamptz := null;
  used integer;
  prior text;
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
    if pr_code is not null then
      if jsonb_typeof(p_pricing -> 'coupon_max_uses') = 'number' then pr_max := (p_pricing -> 'coupon_max_uses')::text::integer; end if;
      if jsonb_typeof(p_pricing -> 'coupon_per_phone') = 'number' then pr_per := (p_pricing -> 'coupon_per_phone')::text::integer; end if;
      if jsonb_typeof(p_pricing -> 'coupon_expires') = 'string' then pr_expires := (p_pricing ->> 'coupon_expires')::timestamptz; end if;
      if pr_max < 0 or pr_max > 1000000 or pr_per < 0 or pr_per > 1000 then raise exception 'invalid_pricing'; end if;
    end if;
    if pr_ship <> round(pr_ship, 2) or pr_disc <> round(pr_disc, 2) then raise exception 'invalid_pricing'; end if;
  end if;

  if p_idem is not null and p_idem !~ '^[A-Za-z0-9_-]{16,64}$' then raise exception 'invalid_request'; end if;

  -- fake-order guards, serialised per store so parallel requests cannot slip past the counts
  perform pg_advisory_xact_lock(hashtext('orderly:store'), hashtext(s.id::text));
  -- a repeated submit with the same key (double click, retry) returns the first order instead of creating another
  if p_idem is not null then
    select o.public_id into prior from public.orders o where o.seller_id = s.id and o.idempotency_key = p_idem;
    if found then return prior; end if;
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
                             source, review_status, customer_user_id, governorate, shipping_fee, discount, coupon_code, idempotency_key)
  values (s.id, cname, cphone, nullif(caddr, ''), 'other', nullif(cnotes, ''),
          pr_pay, 'unpaid', 'pending', 'new', 'storefront', 'pending', p_user, pr_gov, pr_ship, pr_disc, pr_code, p_idem)
  returning id, public_id into new_id, pub;

  insert into public.order_items (order_id, name, quantity, price, position)
  select new_id, e.value ->> 'name', (e.value ->> 'quantity')::integer, (e.value ->> 'price')::numeric, (e.ord - 1)::integer
    from jsonb_array_elements(items) with ordinality as e(value, ord);
  if pr_code is not null then
    insert into public.coupon_uses (seller_id, code, order_id, phone_key) values (s.id, pr_code, new_id, phone_digits);
  end if;
  return pub;
end;
$$;
revoke all on function public.submit_store_order(text, jsonb, jsonb, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_store_order(text, jsonb, jsonb, uuid, jsonb, text) to service_role;

create or replace function public.orders_guard_review() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  via_review boolean := coalesce(current_setting('orderly.review', true), 'off') = 'on';
  via_anon boolean := coalesce(current_setting('orderly.anonymize', true), 'off') = 'on';
begin
  -- seller_id is already protected by the older seller_id_is_immutable trigger
  if new.source is distinct from old.source or (new.customer_user_id is distinct from old.customer_user_id and not (via_anon and new.customer_user_id is null)) then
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

-- Deleting a customer account keeps the merchant's orders but removes the person from them.
create or replace function public.anonymize_customer(p_user uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  if p_user is null then raise exception 'invalid_request'; end if;
  perform set_config('orderly.anonymize', 'on', true);
  update public.orders
     set customer_name = 'عميل محذوف', customer_phone = '00000000', customer_address = null, notes = null, customer_user_id = null
   where customer_user_id = p_user;
  get diagnostics n = row_count;
  delete from public.customers where id = p_user;
  perform set_config('orderly.anonymize', 'off', true);
  return n;
end;
$$;
revoke all on function public.anonymize_customer(uuid) from public, anon, authenticated;
grant execute on function public.anonymize_customer(uuid) to service_role;
