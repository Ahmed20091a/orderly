-- Orderly — 0003: security hardening after the unified review
-- Run after 0001_init.sql and 0002_seed.sql.
--
-- Contents:
--   1. Distributed, atomic rate limiting in Postgres (works across instances).
--   2. Admin authorization + AAL2 enforced inside the database for every
--      mutating admin operation, so a missed server check cannot open the door.
--   3. handle_new_user trigger: every auth user gets a seller row.
--   4. Free plan limit race fixed with a per-seller transaction lock.
--   5. Audit log: append-only for every API role, with a documented
--      maintenance path (GUC) and an honest note about the DB owner.

-- ---------------------------------------------------------------------------
-- 1. Distributed rate limiting
-- ---------------------------------------------------------------------------

create table if not exists public.rate_limits (
  key_hash text primary key,
  window_started_at timestamptz not null default now(),
  request_count integer not null default 1 check (request_count >= 0)
);

alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

-- Atomic: one upsert does the read-modify-write, so concurrent requests from
-- different instances cannot both see a stale counter.
create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  used integer;
begin
  if p_limit < 1 or p_limit > 10000 then
    raise exception 'invalid_rate_limit';
  end if;
  if p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid_rate_window';
  end if;
  if p_key is null or length(p_key) < 8 or length(p_key) > 200 then
    raise exception 'invalid_rate_key';
  end if;

  insert into public.rate_limits as rl (key_hash, window_started_at, request_count)
  values (p_key, now(), 1)
  on conflict (key_hash) do update set
    request_count = case
      when rl.window_started_at + make_interval(secs => p_window_seconds) <= now() then 1
      else rl.request_count + 1
    end,
    window_started_at = case
      when rl.window_started_at + make_interval(secs => p_window_seconds) <= now() then now()
      else rl.window_started_at
    end
  returning rl.request_count into used;

  return used <= p_limit;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Admin authorization inside the database
-- ---------------------------------------------------------------------------

-- Raises unless the caller is a signed-in admin with a verified second factor.
-- auth.jwt() carries the assurance level of the current session.
create or replace function public.assert_admin_aal2() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_admin() then
    raise exception 'forbidden';
  end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'mfa_required';
  end if;
end;
$$;

revoke all on function public.assert_admin_aal2() from public, anon;
grant execute on function public.assert_admin_aal2() to authenticated;

create or replace function public.admin_set_seller_status(p_seller_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_admin_aal2();
  if p_status not in ('active', 'suspended') then
    raise exception 'invalid_status';
  end if;
  update public.sellers set status = p_status, updated_at = now() where id = p_seller_id;
  if not found then
    raise exception 'seller_not_found';
  end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('seller.status_changed', auth.uid(), 'seller', p_seller_id::text,
          jsonb_build_object('status', p_status));
end;
$$;

create or replace function public.admin_update_settings(p_settings jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare
  limit_value integer;
begin
  perform public.assert_admin_aal2();
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'invalid_settings';
  end if;
  limit_value := (p_settings ->> 'freePlanMonthlyOrders')::integer;
  if limit_value is null or limit_value < 1 or limit_value > 10000 then
    raise exception 'invalid_settings';
  end if;
  insert into public.platform_settings (key, value, updated_at)
  values ('platform', p_settings, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('settings.updated', auth.uid(), 'platform_settings', 'platform',
          jsonb_build_object('freePlanMonthlyOrders', limit_value));
end;
$$;

revoke all on function public.admin_set_seller_status(uuid, text) from public, anon;
revoke all on function public.admin_update_settings(jsonb) from public, anon;
grant execute on function public.admin_set_seller_status(uuid, text) to authenticated;
grant execute on function public.admin_update_settings(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Every auth user gets a seller row
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  store text;
  owner_name text;
  phone text;
begin
  store := coalesce(nullif(btrim(new.raw_user_meta_data ->> 'store_name'), ''), 'متجري');
  if char_length(store) < 2 then
    store := 'متجري';
  end if;
  owner_name := coalesce(new.raw_user_meta_data ->> 'owner_name', '');
  phone := coalesce(new.raw_user_meta_data ->> 'phone', '');

  -- The trigger only ever reads profile fields. seller_id, status and any
  -- privilege field can never come from client metadata.
  insert into public.sellers (id, email, store_name, owner_name, phone, whatsapp)
  values (new.id, coalesce(new.email, ''), left(store, 80), left(owner_name, 80),
          left(phone, 20), left(phone, 20))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 4. Free plan limit: no race between concurrent requests
-- ---------------------------------------------------------------------------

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

  -- Serialise order creation per seller for the rest of this transaction, so
  -- two parallel requests cannot both read the same "used" count.
  perform pg_advisory_xact_lock(hashtext(new.seller_id::text));

  limit_count := public.free_plan_limit();
  select count(*) into used
    from public.orders
   where seller_id = new.seller_id
     and created_at >= date_trunc('month', now())
     and status not in ('cancelled', 'returned');

  if used >= limit_count then
    raise exception 'free_plan_limit_reached';
  end if;

  new.public_id := encode(gen_random_bytes(24), 'hex');
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Audit log
-- ---------------------------------------------------------------------------

-- Append-only for every API role. A DELETE is allowed only for maintenance
-- (retention), and only when the operator explicitly sets the GUC on the
-- session: select set_config('orderly.audit_maintenance','on',true);
-- The database owner can always disable the trigger or drop it; this table is
-- tamper-evident against the API, not against the owner.
create or replace function public.prevent_audit_mutation() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' and coalesce(current_setting('orderly.audit_maintenance', true), 'off') = 'on' then
    return old;
  end if;
  raise exception 'audit_log_is_append_only';
end;
$$;

drop trigger if exists audit_log_no_update_delete on public.audit_log;
create trigger audit_log_no_update_delete
before update or delete on public.audit_log
for each row execute function public.prevent_audit_mutation();

revoke insert, update, delete, truncate on public.audit_log from anon, authenticated;
grant insert, select on public.audit_log to service_role;
revoke update, delete, truncate on public.audit_log from service_role;
