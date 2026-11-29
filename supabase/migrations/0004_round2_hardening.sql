-- Orderly — 0004: round 2 hardening
-- Run after 0001, 0002 and 0003.
--
--   1. Rate limiting: one Postgres source of truth, composite key (scope, identity),
--      atomic counter, no application-side fallback.
--   2. Admin: every admin read and write is an RPC that re-checks admin membership
--      and AAL2 inside the database. First-admin bootstrap is atomic.
--   3. Public tracking: one RPC returns an explicit allowlist of fields.
--   4. Free plan limit: advisory lock on insert AND on re-opening a cancelled or
--      returned order, counted in UTC.
--   5. Audit log: no app role can change it, maintenance goes through one
--      owner-only function, details are screened for secrets and personal data.
--   6. Signup trigger: empty search_path, profile fields only, sanitized.

-- ---------------------------------------------------------------------------
-- 1. Rate limiting
-- ---------------------------------------------------------------------------

drop function if exists public.consume_rate_limit(text, integer, integer);
drop table if exists public.rate_limits;

create table public.rate_limits (
  scope text not null check (scope ~ '^[a-z0-9:_-]{1,40}$'),
  identity_hash text not null check (identity_hash ~ '^[a-f0-9]{64}$'),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 1 check (request_count >= 0),
  primary key (scope, identity_hash)
);

alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

-- One INSERT .. ON CONFLICT DO UPDATE is the whole read-modify-write. Postgres
-- locks the conflicting row, so concurrent calls from any number of app
-- instances and connections are counted exactly once each.
create or replace function public.consume_rate_limit(
  p_scope text,
  p_identity_hash text,
  p_limit integer,
  p_window_seconds integer
) returns table (allowed boolean, retry_after_seconds integer)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  used integer;
  started timestamptz;
begin
  if p_limit < 1 or p_limit > 10000 then
    raise exception 'invalid_rate_limit';
  end if;
  if p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid_rate_window';
  end if;

  insert into public.rate_limits as rl (scope, identity_hash, window_started_at, request_count)
  values (p_scope, p_identity_hash, now(), 1)
  on conflict (scope, identity_hash) do update set
    request_count = case
      when rl.window_started_at + make_interval(secs => p_window_seconds) <= now() then 1
      else rl.request_count + 1
    end,
    window_started_at = case
      when rl.window_started_at + make_interval(secs => p_window_seconds) <= now() then now()
      else rl.window_started_at
    end
  returning rl.request_count, rl.window_started_at into used, started;

  -- Housekeeping: expired rows are useless, drop a few now and then.
  if random() < 0.01 then
    delete from public.rate_limits where window_started_at < now() - interval '2 days';
  end if;

  allowed := used <= p_limit;
  retry_after_seconds := case
    when used <= p_limit then 0
    else least(p_window_seconds, greatest(1, ceil(extract(epoch from (started + make_interval(secs => p_window_seconds) - now())))::integer))
  end;
  return next;
end;
$$;

revoke all on function public.consume_rate_limit(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Admin
-- ---------------------------------------------------------------------------

alter table public.admins add column if not exists is_bootstrap boolean not null default false;
-- At most one bootstrap admin can ever exist, even if the function below were bypassed.
create unique index if not exists admins_single_bootstrap on public.admins ((true)) where is_bootstrap;

-- Atomic first-admin claim. The advisory lock serialises concurrent callers and
-- the partial unique index is a second, independent guard.
create or replace function public.claim_first_admin(p_user_id uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_user_id is null or not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'unknown_user';
  end if;
  perform pg_advisory_xact_lock(hashtext('orderly:first_admin'));
  if exists (select 1 from public.admins) then
    return false;
  end if;
  insert into public.admins (user_id, note, is_bootstrap) values (p_user_id, 'bootstrap', true);
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('admin.bootstrap', p_user_id, 'admin', p_user_id::text,
          jsonb_build_object('method', 'bootstrap_token'));
  return true;
exception when unique_violation then
  return false;
end;
$$;

revoke all on function public.claim_first_admin(uuid) from public, anon, authenticated;
grant execute on function public.claim_first_admin(uuid) to service_role;

-- Caller's own admin state, for the UI. Reveals nothing about anyone else.
create or replace function public.admin_access() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'admin', public.is_admin(),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1')
  );
$$;
revoke all on function public.admin_access() from public, anon;
grant execute on function public.admin_access() to authenticated;

create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  month_start timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
begin
  perform public.assert_admin_aal2();
  return jsonb_build_object(
    'sellers', jsonb_build_object(
      'total', (select count(*) from public.sellers),
      'active', (select count(*) from public.sellers where status = 'active'),
      'suspended', (select count(*) from public.sellers where status = 'suspended')
    ),
    'orders', jsonb_build_object(
      'total', (select count(*) from public.orders),
      'thisMonth', (select count(*) from public.orders where created_at >= month_start),
      'byStatus', coalesce((
        select jsonb_object_agg(status, n)
          from (select status, count(*) as n from public.orders group by status) s
      ), '{}'::jsonb)
    )
  );
end;
$$;

create or replace function public.admin_list_sellers()
returns table (
  id uuid, store_name text, owner_name text, email text, phone text, status text,
  created_at timestamptz, orders_count bigint, last_order_at timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  return query
    select s.id, s.store_name, s.owner_name, s.email, s.phone, s.status, s.created_at,
           count(o.id), max(o.created_at)
      from public.sellers s
      left join public.orders o on o.seller_id = s.id
     group by s.id
     order by s.created_at desc;
end;
$$;

-- Audit rows never store an email. An admin who opens the audit page sees the
-- actor's email through the sellers table, at read time only.
create or replace function public.admin_audit_log(p_limit integer default 200)
returns table (
  id bigint, action text, actor_email text, target_type text, target_id text,
  details jsonb, created_at timestamptz
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  return query
    select a.id, a.action, s.email, a.target_type, a.target_id, a.details, a.created_at
      from public.audit_log a
      left join public.sellers s on s.id = a.actor_id
     order by a.created_at desc, a.id desc
     limit least(greatest(coalesce(p_limit, 200), 1), 500);
end;
$$;

create or replace function public.admin_get_settings() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  return coalesce((select value from public.platform_settings where key = 'platform'), '{}'::jsonb);
end;
$$;

-- Only allowlisted keys are stored, whatever the caller sends.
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
  limit_value := (p_settings ->> 'freePlanMonthlyOrders')::integer;
  if limit_value is null or limit_value < 1 or limit_value > 10000 then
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

revoke all on function public.admin_stats() from public, anon;
revoke all on function public.admin_list_sellers() from public, anon;
revoke all on function public.admin_audit_log(integer) from public, anon;
revoke all on function public.admin_get_settings() from public, anon;
revoke all on function public.admin_update_settings(jsonb) from public, anon;
grant execute on function public.admin_stats() to authenticated;
grant execute on function public.admin_list_sellers() to authenticated;
grant execute on function public.admin_audit_log(integer) to authenticated;
grant execute on function public.admin_get_settings() to authenticated;
grant execute on function public.admin_update_settings(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Public tracking
-- ---------------------------------------------------------------------------

-- Seller decides whether a contact number is shown on the tracking page.
alter table public.sellers add column if not exists show_contact_on_tracking boolean not null default false;
grant insert (show_contact_on_tracking) on public.sellers to authenticated;
grant update (show_contact_on_tracking) on public.sellers to authenticated;

-- First word + first letter of the second word. Same rule as maskCustomerName().
create or replace function public.mask_customer_name(p_name text) returns text
language sql immutable set search_path = pg_catalog as $$
  select case
    when array_length(w, 1) is null then ''
    when array_length(w, 1) = 1 then w[1]
    else w[1] || ' ' || left(w[2], 1) || '.'
  end
  from (select regexp_split_to_array(btrim(coalesce(p_name, '')), '\s+') as w) t;
$$;

-- The only way the app reads an order for an anonymous visitor. The field list
-- below is the whole public contract: no notes, address, customer phone,
-- payment method, item prices, seller id or seller email. Store contact is
-- included only when the seller opted in.
create or replace function public.get_public_order(p_public_id text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  o public.orders%rowtype;
  s public.sellers%rowtype;
begin
  if p_public_id is null or p_public_id !~ '^[a-f0-9]{48}$' then
    return null;
  end if;
  select * into o from public.orders where public_id = p_public_id;
  if not found then return null; end if;
  select * into s from public.sellers where id = o.seller_id;
  if not found or s.status <> 'active' then return null; end if;

  return jsonb_build_object(
    'publicId', o.public_id,
    'storeName', s.store_name,
    'storePhone', case when s.show_contact_on_tracking
                       then nullif(coalesce(nullif(s.whatsapp, ''), s.phone), '') end,
    'customerName', public.mask_customer_name(o.customer_name),
    'status', o.status,
    'deliveryStatus', o.delivery_status,
    'paymentStatus', o.payment_status,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity) order by i.position)
        from public.order_items i where i.order_id = o.id
    ), '[]'::jsonb),
    'total', o.total,
    'currency', s.currency,
    'createdAt', o.created_at,
    'updatedAt', o.updated_at
  );
end;
$$;

revoke all on function public.get_public_order(text) from public, anon, authenticated;
grant execute on function public.get_public_order(text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Free plan limit
-- ---------------------------------------------------------------------------

-- Policy: cancelled and returned orders do not count toward the monthly limit.
-- The month is calendar month in UTC. Re-opening a cancelled or returned order
-- is a new use of quota, so it takes the same lock and re-checks the limit.
create or replace function public.orders_before_insert() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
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

  -- Maintenance mode (admin setting) stops NEW orders only. Existing orders can
  -- still be read, edited, tracked by customers and cancelled.
  if coalesce((select (value ->> 'maintenanceMode')::boolean
                 from public.platform_settings where key = 'platform'), false) then
    raise exception 'maintenance_mode';
  end if;

  perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(new.seller_id::text));

  limit_count := public.free_plan_limit();
  select count(*) into used
    from public.orders
   where seller_id = new.seller_id
     and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
     and status not in ('cancelled', 'returned');

  if new.status not in ('cancelled', 'returned') and used >= limit_count then
    raise exception 'free_plan_limit_reached';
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
  if old.status in ('cancelled', 'returned') and new.status not in ('cancelled', 'returned')
     and old.created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(new.seller_id::text));
    select count(*) into used
      from public.orders
     where seller_id = new.seller_id
       and id <> new.id
       and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
       and status not in ('cancelled', 'returned');
    if used >= public.free_plan_limit() then
      raise exception 'free_plan_limit_reached';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_before_reopen_guard on public.orders;
create trigger orders_before_reopen_guard
before update of status on public.orders
for each row execute function public.orders_before_reopen();

-- ---------------------------------------------------------------------------
-- 5. Audit log
-- ---------------------------------------------------------------------------

drop trigger if exists audit_log_no_change on public.audit_log;
drop function if exists public.audit_log_append_only();

-- UPDATE, DELETE and TRUNCATE are refused for everybody, except a DELETE issued
-- by the table owner while audit_log_purge() is running. A role that was granted
-- DELETE by mistake still cannot use the maintenance flag: the check is on the
-- current role, not only on the flag.
create or replace function public.prevent_audit_mutation() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  owner_name name;
begin
  select tableowner into owner_name from pg_tables
   where schemaname = 'public' and tablename = 'audit_log';
  if tg_op = 'DELETE'
     and coalesce(current_setting('orderly.audit_maintenance', true), 'off') = 'on'
     and current_user = owner_name then
    return old;
  end if;
  raise exception 'audit_log_is_append_only';
end;
$$;

drop trigger if exists audit_log_no_update_delete on public.audit_log;
create trigger audit_log_no_update_delete
before update or delete on public.audit_log
for each row execute function public.prevent_audit_mutation();

drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate
before truncate on public.audit_log
for each statement execute function public.prevent_audit_mutation();

-- Rows must not carry secrets or personal data. The email column is never used.
create or replace function public.audit_log_sanitize() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.actor_email := null;
  if new.details is not null
     and new.details::text ~* '"[^"]*(password|passwd|secret|token|api_?key|service_?role|authorization|cookie|jwt|phone|address|email)[^"]*"\s*:' then
    raise exception 'audit_details_rejected';
  end if;
  return new;
end;
$$;

drop trigger if exists audit_log_sanitize_insert on public.audit_log;
create trigger audit_log_sanitize_insert
before insert on public.audit_log
for each row execute function public.audit_log_sanitize();

-- The only maintenance path: retention purge, run by the database owner
-- (psql / SQL editor as postgres). Not callable from the API. It keeps at
-- least 90 days and records the purge itself.
create or replace function public.audit_log_purge(p_older_than interval) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  removed bigint;
begin
  if p_older_than < interval '90 days' then
    raise exception 'retention_too_short';
  end if;
  perform set_config('orderly.audit_maintenance', 'on', true);
  delete from public.audit_log where created_at < now() - p_older_than;
  get diagnostics removed = row_count;
  perform set_config('orderly.audit_maintenance', 'off', true);
  insert into public.audit_log (action, target_type, details)
  values ('audit.purged', 'audit_log', jsonb_build_object('removed', removed));
  return removed;
end;
$$;
revoke all on function public.audit_log_purge(interval) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Signup trigger
-- ---------------------------------------------------------------------------

-- Reads three profile fields from user metadata and nothing else. Role, status,
-- seller id and plan can never come from the client. Empty search_path: every
-- object is schema qualified. If the insert fails the whole signup fails, so no
-- account is left without a seller row.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  store text;
  owner text;
  phone text;
begin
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 7. Atomic order edit
-- ---------------------------------------------------------------------------

-- Updates the customer fields and replaces the items in ONE statement, so one
-- transaction: either everything changes or nothing does. SECURITY INVOKER, so
-- row level security still decides which orders the caller may touch. A caller
-- who does not own the order updates zero rows and gets 'order_not_found'.
create or replace function public.update_order_details(
  p_order_id uuid,
  p_order jsonb,
  p_items jsonb
) returns uuid
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  updated_id uuid;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1
     or jsonb_array_length(p_items) > 100 then
    raise exception 'invalid_items';
  end if;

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
  -- orders.total follows the items through the recalculation trigger.
  return p_order_id;
end;
$$;

revoke all on function public.update_order_details(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.update_order_details(uuid, jsonb, jsonb) to authenticated;
