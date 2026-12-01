-- 0075 revoked base-table SELECT from anon and authenticated; the permissive policy that went with it is now dead weight.
drop policy if exists platform_settings_read on public.platform_settings;
