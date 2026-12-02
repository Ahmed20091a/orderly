-- Subscription plans (owner ask, 2 Dec 2026): the free plan stays 50 accepted orders per
-- calendar month per store (already enforced). A paid plan lifts the limit to a per-seller
-- number (default 300) that the owner activates, adjusts and revokes manually from the admin
-- panel after manual payment (Vodafone Cash / InstaPay). Activation and revocation are
-- audited. Expiry reverts the seller to the free limit automatically. Prices live in
-- platform_settings so the owner can edit them without code.

create table if not exists public.seller_plans (
  seller_id uuid primary key references public.sellers(id) on delete cascade,
  monthly_limit integer not null default 300 check (monthly_limit between 1 and 100000),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  note text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.seller_plans enable row level security;
-- Sellers read their own plan; writes happen only through the audited admin RPCs.
create policy seller_plans_select_own on public.seller_plans
  for select to authenticated using (seller_id = auth.uid());
grant select on public.seller_plans to authenticated;

-- The effective monthly accepted-orders limit for a seller: the paid plan's number while it
-- is active (no expiry or expiry in the future), otherwise the platform free limit.
create or replace function public.seller_monthly_order_limit(p_seller uuid)
returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(
    (select sp.monthly_limit from public.seller_plans sp
      where sp.seller_id = p_seller and (sp.expires_at is null or sp.expires_at > now())),
    public.free_plan_limit()
  );
$$;

-- The seller's own plan card: plan name, effective limit, this month's usage, expiry.
create or replace function public.my_plan()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_seller uuid := auth.uid();
  v_limit integer;
  v_used integer;
  v_plan text := 'free';
  v_expires timestamptz;
begin
  if v_seller is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.sellers s where s.id = v_seller) then raise exception 'seller_not_found'; end if;
  select sp.monthly_limit, sp.expires_at into v_limit, v_expires
    from public.seller_plans sp
   where sp.seller_id = v_seller and (sp.expires_at is null or sp.expires_at > now());
  if found then
    v_plan := 'paid';
  else
    v_limit := public.free_plan_limit();
  end if;
  select count(*) into v_used from public.orders
   where seller_id = v_seller and review_status = 'accepted' and replacement_of is null
     and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
     and status not in ('cancelled', 'returned');
  return jsonb_build_object('plan', v_plan, 'limit', v_limit, 'used', v_used, 'expires_at', v_expires);
end;
$$;
revoke all on function public.my_plan() from public, anon;
grant execute on function public.my_plan() to authenticated;

-- The owner activates or adjusts a paid plan for a seller (manual payment off-platform).
create or replace function public.admin_set_seller_plan(p_seller uuid, p_monthly_limit integer, p_expires_at timestamptz, p_note text default '')
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  if not exists (select 1 from public.sellers s where s.id = p_seller) then raise exception 'seller_not_found'; end if;
  if p_monthly_limit is null or p_monthly_limit < 1 or p_monthly_limit > 100000 then raise exception 'invalid_plan'; end if;
  if p_expires_at is not null and p_expires_at <= now() then raise exception 'invalid_plan_expiry'; end if;
  insert into public.seller_plans (seller_id, monthly_limit, expires_at, note, updated_at)
  values (p_seller, p_monthly_limit, p_expires_at, left(coalesce(p_note, ''), 200), now())
  on conflict (seller_id) do update
    set monthly_limit = excluded.monthly_limit,
        expires_at = excluded.expires_at,
        note = excluded.note,
        updated_at = now();
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('seller_plan.activated', auth.uid(), 'sellers', p_seller::text,
          jsonb_build_object('monthly_limit', p_monthly_limit, 'expires_at', p_expires_at));
end;
$$;

-- The owner reverts a seller back to the free plan.
create or replace function public.admin_revoke_seller_plan(p_seller uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  delete from public.seller_plans where seller_id = p_seller;
  if not found then raise exception 'plan_not_found'; end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('seller_plan.revoked', auth.uid(), 'sellers', p_seller::text, jsonb_build_object('revoked', true));
end;
$$;
revoke all on function public.admin_set_seller_plan(uuid, integer, timestamptz, text) from public, anon, authenticated;
revoke all on function public.admin_revoke_seller_plan(uuid) from public, anon, authenticated;
grant execute on function public.admin_set_seller_plan(uuid, integer, timestamptz, text) to authenticated;
grant execute on function public.admin_revoke_seller_plan(uuid) to authenticated;

-- Order limits follow the seller's effective plan instead of always the free limit.
create or replace function public.orders_before_insert()
returns trigger language plpgsql security definer set search_path = public, extensions, pg_temp as $$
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
$$;

create or replace function public.orders_before_reopen()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  used integer;
begin
  if old.status in ('cancelled', 'returned') and new.status not in ('cancelled', 'returned')
     and old.replacement_of is null
     and old.created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(new.seller_id::text));
    select count(*) into used
      from public.orders
      where seller_id = new.seller_id
        and id <> new.id
        and replacement_of is null
        and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
        and status not in ('cancelled', 'returned');
    if used >= public.seller_monthly_order_limit(new.seller_id) then
      raise exception 'free_plan_limit_reached';
    end if;
  end if;
  return new;
end;
$$;

-- Admin seller list gains the plan columns.
drop function if exists public.admin_list_sellers();
create or replace function public.admin_list_sellers()
returns table(id uuid, store_name text, owner_name text, email text, phone text, status text,
              created_at timestamptz, orders_count bigint, last_order_at timestamptz,
              plan text, plan_limit integer, plan_expires_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  return query
    select s.id, s.store_name, s.owner_name, s.email, s.phone, s.status, s.created_at,
           count(o.id), max(o.created_at),
           case when sp.seller_id is not null and (sp.expires_at is null or sp.expires_at > now())
                then 'paid' else 'free' end,
           sp.monthly_limit, sp.expires_at
      from public.sellers s
      left join public.orders o on o.seller_id = s.id
      left join public.seller_plans sp on sp.seller_id = s.id
     group by s.id, sp.seller_id, sp.monthly_limit, sp.expires_at
     order by s.created_at desc;
end;
$$;
revoke all on function public.admin_list_sellers() from public, anon;
grant execute on function public.admin_list_sellers() to authenticated;

-- Audit allowlist: the plan RPCs write seller_plan.activated / seller_plan.revoked, so the
-- sanitize trigger must know them (same shape rules as the other audited actions).
create or replace function public.audit_log_sanitize()
 returns trigger
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'admin.signed_in', 'settings.updated', 'seller.status_changed', 'audit.purged', 'help_ticket.deleted', 'help.staff_reply', 'help.admin_reply', 'help.admin_note', 'help.ticket_status', 'payment.exception_reviewed', 'google.rotation_failed', 'order.paid_cancelled', 'order.replacement_created', 'seller_plan.activated', 'seller_plan.revoked') then
    raise exception 'audit_action_not_allowed';
  end if;
  -- round 4: an empty object is rejected too (the key loop below would otherwise check nothing)
  if new.details is null or jsonb_typeof(new.details) <> 'object' or new.details = '{}'::jsonb then
    raise exception 'audit_details_rejected';
  end if;

  -- target shape
  if new.action in ('admin.bootstrap', 'admin.signed_in') then
    ok := new.target_type is not distinct from 'admin' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'settings.updated' then
    ok := new.target_type is not distinct from 'platform_settings' and new.target_id is not distinct from 'platform';
  elsif new.action = 'seller.status_changed' then
    ok := new.target_type is not distinct from 'seller' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'help_ticket.deleted' then
    ok := new.target_type is not distinct from 'help_tickets' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'help.staff_reply' then
    ok := new.target_type is not distinct from 'help_ticket' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'payment.exception_reviewed' then
    ok := new.target_type is not distinct from 'order_payment' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'google.rotation_failed' then
    ok := new.target_type is not distinct from 'user' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action in ('help.admin_reply', 'help.admin_note', 'help.ticket_status') then
    ok := new.target_type is not distinct from 'help_ticket' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action in ('order.paid_cancelled', 'order.replacement_created') then
    ok := new.target_type is not distinct from 'order' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action in ('seller_plan.activated', 'seller_plan.revoked') then
    ok := new.target_type is not distinct from 'sellers' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  else
    ok := new.target_type is not distinct from 'audit_log' and new.target_id is null;
  end if;
  if not coalesce(ok, false) then raise exception 'audit_target_rejected'; end if;

  for k, v in select key, value from jsonb_each(new.details) loop
    ok := case
      when new.action = 'admin.bootstrap' and k = 'method' then v = '"bootstrap_token"'::jsonb
      when new.action = 'admin.signed_in' and k = 'method' then v = '"email_code"'::jsonb
      when new.action = 'settings.updated' and k = 'freePlanMonthlyOrders' then
        jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,5}$'
        and v::text::integer between public.free_plan_limit_min() and public.free_plan_limit_max()
      when new.action = 'settings.updated' and k = 'maintenanceMode' then jsonb_typeof(v) = 'boolean'
      when new.action = 'seller.status_changed' and k = 'status' then v in ('"active"'::jsonb, '"suspended"'::jsonb)
      when new.action = 'audit.purged' and k = 'removed' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,15}$'
      when new.action = 'help_ticket.deleted' and k = 'name' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= 80
      when new.action = 'help_ticket.deleted' and k = 'messages' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,10}$'
      when new.action = 'help.staff_reply' and k = 'label' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 2 and 60
      when new.action = 'help.admin_reply' and k = 'author' then v in ('"admin"'::jsonb, '"assistant"'::jsonb)
      when new.action = 'help.admin_note' and k = 'length' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,4}$'
      when new.action = 'help.ticket_status' and k = 'status' then v in ('"waiting_support"'::jsonb, '"answered"'::jsonb, '"closed"'::jsonb)
      when new.action = 'payment.exception_reviewed' and k = 'state' then v in ('"refund_requested"'::jsonb, '"refunded"'::jsonb, '"kept"'::jsonb)
      when new.action = 'google.rotation_failed' and k = 'reason' then v in ('"rotation_failed"'::jsonb, '"cleanup_failed"'::jsonb)
      when new.action = 'order.paid_cancelled' and k = 'from_status' then v::text in ('"new"', '"confirmed"', '"preparing"', '"shipped"', '"delivered"', '"cancelled"', '"returned"')
      when new.action = 'order.paid_cancelled' and k = 'payment_status' then v::text in ('"paid"', '"refunded"')
      when new.action = 'order.paid_cancelled' and k = 'note' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 1 and 200
      when new.action = 'order.replacement_created' and k = 'reason' then v in ('"wrong_order"'::jsonb, '"wrong_tracking"'::jsonb, '"damaged"'::jsonb, '"other"'::jsonb)
      when new.action = 'order.replacement_created' and k = 'original' then jsonb_typeof(v) = 'string' and v #>> '{}' ~ '^[0-9a-f]{8}$'
      when new.action = 'seller_plan.activated' and k = 'monthly_limit' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,6}$' and v::text::integer between 1 and 100000
      when new.action = 'seller_plan.activated' and k = 'expires_at' then (jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= 40) or jsonb_typeof(v) = 'null'
      when new.action = 'seller_plan.revoked' and k = 'revoked' then v = 'true'::jsonb
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'audit_details_rejected';
    end if;
  end loop;
  return new;
end;
$function$;
