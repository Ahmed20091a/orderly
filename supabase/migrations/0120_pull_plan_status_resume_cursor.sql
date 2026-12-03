-- 0120 Shopify pull: honest plan-limit status + reconnect resumes the sync cursor.
-- 1. F2: when the monthly plan limit stops a pull, the run is stored as its own status 'plan' (not a generic 'error').
--    The cursor does not move on a stopped run, and the daily pull retries after 20 hours, so the stored orders really are
--    picked up automatically once the limit renews or the plan is upgraded.
-- 2. F3: reconnecting the SAME store (same web address) keeps the sync cursor (since, since_id) so no orders are skipped
--    or re-read from the start. A different store address resets the cursor to now, as a new store must not inherit it.
-- Both-direction safe: the check only widens (older code writes ok/auth/error/limit/pii, still accepted), and
-- save_platform_pull keeps its exact signature and grants. Older code simply never writes 'plan'.
-- Rollback: update platform_pull set last_status = 'error' where last_status = 'plan'; restore the 0117 check; re-apply the 0033 body of save_platform_pull.
alter table public.platform_pull drop constraint platform_pull_last_status_check;
alter table public.platform_pull add constraint platform_pull_last_status_check
  check (last_status in ('ok', 'auth', 'error', 'limit', 'pii', 'plan'));

create or replace function public.save_platform_pull(p_seller uuid, p_platform text, p_host text, p_sealed text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_platform <> 'shopify' or not exists (select 1 from public.sellers s where s.id = p_seller and s.status = 'active') then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  -- ingest needs a connection row; a pull-only one has a web address that no sealed secret can ever match
  insert into public.platform_connections (seller_id, platform, token, sealed)
  values (p_seller, p_platform, replace(gen_random_uuid()::text, '-', ''), 'pull-only-no-webhook-secret-set')
  on conflict (seller_id, platform) do nothing;
  insert into public.platform_pull (seller_id, platform, host, sealed) values (p_seller, p_platform, p_host, p_sealed)
  on conflict (seller_id, platform) do update
    set host = excluded.host,
        sealed = excluded.sealed,
        since = case when lower(public.platform_pull.host) = lower(excluded.host) then public.platform_pull.since else now() end,
        since_id = case when lower(public.platform_pull.host) = lower(excluded.host) then public.platform_pull.since_id else 0 end,
        last_status = null;
end $$;

revoke all on function public.save_platform_pull(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.save_platform_pull(uuid, text, text, text) to service_role;
