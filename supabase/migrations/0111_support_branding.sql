-- 0111: the admin can set the support agent name and the welcome line shown by the help widget.
-- Both are optional keys inside the existing 'platform' settings row. Compatible both ways:
-- old code that sends only the four old keys keeps whatever is stored here (absent key = keep),
-- and new code reading an old row just gets nulls (the widget falls back to its built-in text).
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
  -- optional keys: present = replace (empty string clears), absent = keep the stored value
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
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('settings.updated', auth.uid(), 'platform_settings', 'platform',
          jsonb_build_object('freePlanMonthlyOrders', limit_value,
                             'maintenanceMode', clean -> 'maintenanceMode'));
end;
$$;

create or replace view public.platform_settings_public
with (security_barrier = true) as
select key,
       jsonb_build_object(
         'platformName', value -> 'platformName',
         'maintenanceMode', value -> 'maintenanceMode',
         'supportWhatsapp', value -> 'supportWhatsapp',
         'freePlanMonthlyOrders', value -> 'freePlanMonthlyOrders',
         'supportAgentName', value -> 'supportAgentName',
         'supportWelcome', value -> 'supportWelcome'
       ) as value
  from public.platform_settings
 where key = 'platform';
