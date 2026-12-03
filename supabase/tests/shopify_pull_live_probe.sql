-- Real-database probe of the Shopify pull cursor functions. Rolled back (nothing persists), every outcome ASSERTED.
-- Usage: psql -v ON_ERROR_STOP=1 -v seller=<seller uuid> -f supabase/tests/shopify_pull_live_probe.sql
begin;
select set_config('probe.seller', :'seller', true);
do $$
declare
  s uuid := current_setting('probe.seller')::uuid;
  h text; sl text; s0 timestamptz; i0 bigint; s1 timestamptz; i1 bigint; st text; ok boolean;
begin
  select host, sealed, since, since_id into h, sl, s0, i0 from platform_pull where seller_id = s and platform = 'shopify';
  if h is null then raise exception 'PROBE SETUP: no pull row'; end if;
  -- same store reconnect keeps both cursors and clears the last status
  perform save_platform_pull(s, 'shopify', h, sl);
  select since, since_id, last_status into s1, i1, st from platform_pull where seller_id = s;
  if s1 is distinct from s0 or i1 is distinct from i0 or st is not null then raise exception 'FAIL: same-store reconnect must keep since and since_id and clear status'; end if;
  raise notice 'PASS same-store reconnect keeps the cursor';
  -- a different store resets the cursor
  perform save_platform_pull(s, 'shopify', 'other-probe-store.myshopify.com', sl);
  select since, since_id into s1, i1 from platform_pull where seller_id = s;
  if i1 <> 0 or s1 <= s0 then raise exception 'FAIL: a different store must reset the cursor'; end if;
  raise notice 'PASS different store resets the cursor';
  -- finish writes status, since and since_id together
  perform finish_platform_pull(s, 'shopify', 'ok', now(), 424242);
  select since_id, last_status into i1, st from platform_pull where seller_id = s;
  if i1 <> 424242 or st <> 'ok' then raise exception 'FAIL: finish must write both cursors and the status in one call'; end if;
  raise notice 'PASS finish_platform_pull writes both cursors in one call';
  -- a non-ok finish moves no cursor
  perform finish_platform_pull(s, 'shopify', 'plan', now() + interval '1 hour', 999999);
  select since_id, last_status into i1, st from platform_pull where seller_id = s;
  if i1 <> 424242 or st <> 'plan' then raise exception 'FAIL: a plan-status finish must store the status and move no cursor'; end if;
  raise notice 'PASS status plan is accepted and moves no cursor';
  -- disabled pull-only connection is re-enabled on reconnect
  update platform_connections set enabled = false where seller_id = s and platform = 'shopify';
  perform save_platform_pull(s, 'shopify', 'other-probe-store.myshopify.com', sl);
  if not (select enabled from platform_connections where seller_id = s and platform = 'shopify') then raise exception 'FAIL: pull-only connection should be re-enabled'; end if;
  raise notice 'PASS disabled pull-only connection re-enabled on reconnect';
  -- a disabled real webhook connection is NOT silently re-enabled
  update platform_connections set enabled = false, sealed = 'probe-real-webhook-secret' where seller_id = s and platform = 'shopify';
  ok := false;
  begin perform save_platform_pull(s, 'shopify', 'other-probe-store.myshopify.com', sl);
  exception when others then ok := (sqlerrm = 'connection_disabled'); end;
  if not ok then raise exception 'FAIL: a disabled webhook connection must raise connection_disabled'; end if;
  raise notice 'PASS disabled webhook connection raises connection_disabled';
end $$;
rollback;
