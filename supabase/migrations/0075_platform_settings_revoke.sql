-- 0075: apply ONLY after the deployed code reads platform_settings_public (0074). From here on the
-- base table is service/definer-only; the API roles see the whitelist view and nothing else.
revoke select on public.platform_settings from anon, authenticated;
