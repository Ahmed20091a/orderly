-- Platform settings and the first admin.
-- Replace the email below with the account you signed up with, then run this
-- file. Admin membership is only ever written here, never from the app.

insert into public.platform_settings (key, value)
values (
  'platform',
  jsonb_build_object(
    'platformName', 'Orderly',
    'freePlanMonthlyOrders', 50,
    'supportWhatsapp', '',
    'maintenanceMode', false
  )
)
on conflict (key) do nothing;

-- insert into public.admins (user_id, note)
-- select id, 'owner' from auth.users where email = 'you@example.com'
-- on conflict (user_id) do nothing;
