-- 0122 One transaction for both cursors. finish_platform_pull used to move the time cursor (since) and the id cursor (since_id) in two
-- separate calls (finish_platform_pull, then advance_platform_pull_cursor), so a failure between them could leave since ahead of since_id.
-- Now finish_platform_pull takes the id too (default null = old behavior) and writes status, since and since_id in ONE update statement.
-- Both-direction safe: older code calls with 4 named args and still works (p_since_id defaults to null); advance_platform_pull_cursor stays in place, unused.
-- Rollback: drop the 5-arg function, re-apply the 0033 four-arg definition and its grants.
drop function if exists public.finish_platform_pull(uuid, text, text, timestamptz);
create or replace function public.finish_platform_pull(p_seller uuid, p_platform text, p_status text, p_since timestamptz, p_since_id bigint default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_since_id is not null and p_since_id < 0 then raise exception 'invalid_cursor' using errcode = '22023'; end if;
  update public.platform_pull
     set last_sync_at = now(), last_status = p_status,
         since = case when p_status = 'ok' and p_since is not null and p_since > since then least(p_since, now()) else since end,
         since_id = case when p_status = 'ok' and p_since_id is not null then greatest(since_id, p_since_id) else since_id end
   where seller_id = p_seller and platform = p_platform;
end $$;
revoke all on function public.finish_platform_pull(uuid, text, text, timestamptz, bigint) from public, anon, authenticated;
grant execute on function public.finish_platform_pull(uuid, text, text, timestamptz, bigint) to service_role;
