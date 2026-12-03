-- 0124 The trigger is the ONLY writer of settings audit rows.
-- 0123 skipped the audit when auth.uid() was set, so a direct SQL session that set the request claim bypassed it. The early return is gone: every
-- insert, update and delete of the 'platform' row writes exactly one 'settings.updated' row, and admin_update_settings no longer inserts its own.
-- actor_id = auth.uid() (the admin on the RPC path, null for a direct database session).
-- The logged limit is the value actually stored: the table check platform_settings_limit_range (1..10000) rejects out-of-range writes before this
-- trigger runs, so audit_log can never show a number other than the one platform_settings holds. No clamp.
-- DELETE: audit_log_sanitize has no delete action, so a delete is logged as 'settings.updated' with the values now in effect (free_plan_limit()
-- falls back to 50, maintenance off), which is what the platform actually uses after the row is gone.
-- Both-direction safe: function bodies only, no schema change. Rollback: re-apply 0123 and 0111 function bodies.
create or replace function public.platform_settings_direct_audit()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  lim integer;
  mm boolean;
begin
  if tg_op = 'DELETE' then
    if old.key <> 'platform' then return old; end if;
    lim := public.free_plan_limit();
    mm := false;
  else
    if new.key <> 'platform' then return new; end if;
    lim := (new.value ->> 'freePlanMonthlyOrders')::integer;
    mm := coalesce((new.value ->> 'maintenanceMode')::boolean, false);
  end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('settings.updated', auth.uid(), 'platform_settings', 'platform',
          jsonb_build_object('freePlanMonthlyOrders', lim, 'maintenanceMode', mm));
  return coalesce(new, old);
end $$;
revoke all on function public.platform_settings_direct_audit() from public, anon, authenticated;
drop trigger if exists platform_settings_direct_audit on public.platform_settings;
create trigger platform_settings_direct_audit after insert or update or delete on public.platform_settings
  for each row execute function public.platform_settings_direct_audit();

-- admin_update_settings: identical to 0111 minus its own audit insert (the trigger writes it).
create or replace function public.admin_update_settings(p_settings jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  limit_value integer;
  clean jsonb;
  cur jsonb;
  v_name text;
  v_welcome text;
begin
  perform public.assert_admin_aal2();
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'invalid_settings';
  end if;
  if jsonb_typeof(p_settings -> 'freePlanMonthlyOrders') is distinct from 'number'
     or (p_settings ->> 'freePlanMonthlyOrders') !~ '^[0-9]{1,5}$' then
    raise exception 'invalid_settings';
  end if;
  limit_value := (p_settings ->> 'freePlanMonthlyOrders')::integer;
  if limit_value < public.free_plan_limit_min() or limit_value > public.free_plan_limit_max() then
    raise exception 'invalid_settings';
  end if;
  select value into cur from public.platform_settings where key = 'platform';
  if p_settings ? 'supportAgentName' then
    v_name := left(btrim(regexp_replace(coalesce(p_settings ->> 'supportAgentName', ''), '[[:cntrl:]<>]', '', 'g')), 30);
  else
    v_name := coalesce(cur ->> 'supportAgentName', '');
  end if;
  if p_settings ? 'supportWelcome' then
    v_welcome := left(btrim(regexp_replace(coalesce(p_settings ->> 'supportWelcome', ''), '[[:cntrl:]<>]', '', 'g')), 300);
  else
    v_welcome := coalesce(cur ->> 'supportWelcome', '');
  end if;
  clean := jsonb_build_object(
    'platformName', left(coalesce(nullif(btrim(p_settings ->> 'platformName'), ''), 'Orderly'), 60),
    'freePlanMonthlyOrders', limit_value,
    'supportWhatsapp', left(regexp_replace(coalesce(p_settings ->> 'supportWhatsapp', ''), '[^0-9+]', '', 'g'), 20),
    'maintenanceMode', coalesce((p_settings ->> 'maintenanceMode')::boolean, false),
    'supportAgentName', v_name,
    'supportWelcome', v_welcome
  );
  insert into public.platform_settings (key, value, updated_at)
  values ('platform', clean, now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end;
$$;
