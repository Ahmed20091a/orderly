-- 0125 Audit actor attribution only for the API gateway role.
-- 0124 recorded actor_id = auth.uid(), which reads the request.jwt.claim settings. A direct SQL session can set those itself, so it could forge the actor.
-- Now the actor is taken from auth.uid() ONLY when session_user = 'authenticator', the login role PostgREST uses for every API request (the claims there come from
-- a verified JWT). Every other session (owner, psql, migrations, any role switched by SET ROLE inside a direct session) records actor_id = null, even when the claim is set.
-- session_user cannot be changed by a plain session (SET SESSION AUTHORIZATION needs superuser), unlike the claims.
-- Trusted roles: authenticator (named here and in the tests). Both-direction safe: function body only. Rollback: re-apply 0124.
create or replace function public.platform_settings_direct_audit()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  lim integer;
  mm boolean;
  who uuid;
begin
  who := case when session_user = 'authenticator' then auth.uid() else null end;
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
  values ('settings.updated', who, 'platform_settings', 'platform',
          jsonb_build_object('freePlanMonthlyOrders', lim, 'maintenanceMode', mm));
  return coalesce(new, old);
end $$;
revoke all on function public.platform_settings_direct_audit() from public, anon, authenticated;
