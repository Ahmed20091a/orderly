-- 0123 Direct edits of platform_settings are audited too.
-- The audited path is admin_update_settings (admin + AAL2), which writes a 'settings.updated' audit row. A direct SQL edit (operator console,
-- migration, test) bypassed it and left no trace (see docs/INCIDENT-LOG.md, 2026-12-03). This trigger writes the same 'settings.updated' row whenever
-- platform_settings changes WITHOUT an authenticated session (auth.uid() is null). Those rows have actor_id null, which marks them as direct database changes;
-- the admin path is unchanged and is not double-logged. No new audit action and no change to audit_log_sanitize: details carry the two allowed keys only.
-- Both-direction safe: additive trigger, no schema change. Rollback: drop trigger platform_settings_direct_audit on public.platform_settings; drop function public.platform_settings_direct_audit().
create or replace function public.platform_settings_direct_audit()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  lim integer;
begin
  if auth.uid() is not null then return new; end if; -- the admin RPC audits its own writes
  if new.key <> 'platform' then return new; end if;
  lim := least(greatest(coalesce((new.value ->> 'freePlanMonthlyOrders')::integer, 50), public.free_plan_limit_min()), public.free_plan_limit_max());
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('settings.updated', null, 'platform_settings', 'platform',
          jsonb_build_object('freePlanMonthlyOrders', lim,
                             'maintenanceMode', coalesce((new.value ->> 'maintenanceMode')::boolean, false)));
  return new;
end $$;
revoke all on function public.platform_settings_direct_audit() from public, anon, authenticated;
drop trigger if exists platform_settings_direct_audit on public.platform_settings;
create trigger platform_settings_direct_audit after insert or update on public.platform_settings
  for each row execute function public.platform_settings_direct_audit();
