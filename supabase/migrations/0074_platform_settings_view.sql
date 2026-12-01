-- 0074: the public read of platform settings goes through a whitelist view, so a future secret
-- key in the settings blob (or a second row) can never leak through the API. The direct table
-- grant is revoked by 0075 once the deployed code reads the view.

create or replace view public.platform_settings_public
with (security_barrier = true) as
select key,
       jsonb_build_object(
         'platformName', value -> 'platformName',
         'maintenanceMode', value -> 'maintenanceMode',
         'supportWhatsapp', value -> 'supportWhatsapp',
         'freePlanMonthlyOrders', value -> 'freePlanMonthlyOrders'
       ) as value
  from public.platform_settings
 where key = 'platform';

grant select on public.platform_settings_public to anon, authenticated;
