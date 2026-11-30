-- Review fixes (round 7). Additive. Rollback: restore the 0016, 0019 and 0020 definitions; alter table public.orders drop column idempotency_fingerprint.

-- 1) Signup code: serialise per user so two parallel requests cannot both pass the cooldown.
create or replace function public.issue_signup_code(p_user uuid, p_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare last_sent timestamptz;
begin
  if p_user is null or p_hash is null then raise exception 'invalid_request'; end if;
  perform pg_advisory_xact_lock(hashtext('orderly:signup-code'), hashtext(p_user::text));
  select last_sent_at into last_sent from public.signup_codes where user_id = p_user;
  if last_sent is not null and last_sent > now() - interval '10 seconds' then return 'cooldown'; end if;
  insert into public.signup_codes (user_id, code_hash, expires_at, attempts, last_sent_at)
  values (p_user, p_hash, now() + interval '10 minutes', 0, now())
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, last_sent_at = now();
  return 'ok';
end;
$$;
revoke all on function public.issue_signup_code(uuid, text) from public, anon, authenticated;
grant execute on function public.issue_signup_code(uuid, text) to service_role;

-- 2) Look unconfirmed accounts up by the same canonical email the one-account rule uses.
create or replace function public.unconfirmed_user_by_email(p_email text) returns uuid
language sql stable security definer set search_path = public, auth, pg_temp as $$
  select id from auth.users where public.canonical_email(email) = public.canonical_email(p_email) and email_confirmed_at is null limit 1;
$$;
revoke all on function public.unconfirmed_user_by_email(text) from public, anon, authenticated;
grant execute on function public.unconfirmed_user_by_email(text) to service_role;

-- 3) Order items of a pending storefront order are locked for the old order AND the new one when an item moves.
create or replace function public.order_items_lock_pending() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare o public.orders%rowtype;
begin
  if current_user <> 'authenticated' then
    return coalesce(new, old);
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    select * into o from public.orders where id = old.order_id;
    if found and o.source = 'storefront' and o.review_status = 'pending' then raise exception 'order_pending_review'; end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    select * into o from public.orders where id = new.order_id;
    if found and o.source = 'storefront' and o.review_status = 'pending' then raise exception 'order_pending_review'; end if;
  end if;
  return coalesce(new, old);
end;
$$;

-- 4) Idempotency key is tied to the order content: the same key with different content is refused.
alter table public.orders add column if not exists idempotency_fingerprint text;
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
  prior_fp text;
  fp text;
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

  fp := md5(concat_ws('|', p_slug, phone_digits, cname, caddr, cnotes, items::text, pr_gov, pr_ship::text, pr_disc::text, pr_code, pr_pay));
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
$$;
revoke all on function public.submit_store_order(text, jsonb, jsonb, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_store_order(text, jsonb, jsonb, uuid, jsonb, text) to service_role;

-- 5) A payment that arrives for a rejected, cancelled or returned order is recorded as 'order_closed' (needs a refund), not paid.
do $$ declare cname text; begin
  select conname into cname from pg_constraint where conrelid = 'public.order_payments'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%amount_mismatch%';
  if cname is not null then execute format('alter table public.order_payments drop constraint %I', cname); end if;
end $$;
alter table public.order_payments add constraint order_payments_outcome_check check (outcome in ('paid', 'amount_mismatch', 'failed', 'order_closed'));
create or replace function public.record_gateway_payment(p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders%rowtype;
  expected bigint;
  n int;
begin
  if p_ref_prefix is null or p_ref_prefix !~ '^[0-9a-f]{32}$' or p_txn is null or btrim(p_txn) = '' or char_length(p_txn) > 64 then
    return 'invalid';
  end if;
  select count(*) into n from public.orders where seller_id = p_seller and left(public_id, 32) = p_ref_prefix;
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
$$;
revoke all on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean) to service_role;

-- 6) The internal switches (orderly.review / orderly.anonymize) count only when the update runs inside one of our own
--    functions (current_user is the function owner). A signed-in seller who sets them in his own session is ignored.
create or replace function public.orders_guard_review() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  internal boolean := current_user not in ('authenticated', 'anon');
  via_review boolean := internal and coalesce(current_setting('orderly.review', true), 'off') = 'on';
  via_anon boolean := internal and coalesce(current_setting('orderly.anonymize', true), 'off') = 'on';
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
