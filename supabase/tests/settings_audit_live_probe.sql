-- Real-database probe for migration 0124 (trigger = single audit writer). One rolled-back transaction, outcomes asserted.
-- Audit rows are counted by the writing transaction (xmin = txid_current), so other sessions cannot change the counts.
-- Usage: psql -v ON_ERROR_STOP=1 -f supabase/tests/settings_audit_live_probe.sql
begin;
select 'db_identity', current_database(), current_user, inet_server_addr()::text as server_ip, (select setting from pg_settings where name='server_version') as pg_version, (select count(*) from pg_tables where schemaname='public') as public_tables;
create temp table _probe_result(step text, ok boolean, detail text) on commit drop;
do $$
declare
  n int; last_lim int; last_actor uuid; old_v jsonb; e text;
  me uuid := '00000000-0000-4000-8000-000000000abc';
begin
  select value into old_v from platform_settings where key = 'platform';
  -- 1 direct edit, no claim: one row, actor null, logged = stored
  update platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '75') where key = 'platform';
  select count(*) into n from audit_log where action='settings.updated' and xmin::text::bigint = txid_current();
  select (details->>'freePlanMonthlyOrders')::int, actor_id into last_lim, last_actor from audit_log where action='settings.updated' and xmin::text::bigint = txid_current() order by id desc limit 1;
  if n <> 1 or last_lim <> 75 or last_actor is not null then raise exception 'FAIL direct edit: rows %, limit %, actor %', n, last_lim, last_actor; end if;
  raise notice 'PASS direct edit: 1 row, limit 75, actor null';
  -- 2 claim-set direct edit: still audited once, actor stays null (only session_user authenticator, the PostgREST login, may attribute a uid; that path is tested locally by scripts/settings-audit-check.mjs)
  perform set_config('request.jwt.claim.sub', me::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  update platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '80') where key = 'platform';
  select count(*) into n from audit_log where action='settings.updated' and xmin::text::bigint = txid_current();
  select actor_id into last_actor from audit_log where action='settings.updated' and xmin::text::bigint = txid_current() order by id desc limit 1;
  if n <> 2 or last_actor is not null then raise exception 'FAIL claim-set edit: total rows %, actor % (must be null: session_user % is not the gateway role)', n, last_actor, session_user; end if;
  raise notice 'PASS claim-set edit: audited once more, actor null (forged claim not trusted, session_user = %)', session_user;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  -- 3 out of range: rejected, no new row
  begin
    update platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '10001') where key = 'platform';
    raise exception 'FAIL out-of-range write was accepted';
  exception when check_violation then raise notice 'PASS out-of-range 10001 rejected by platform_settings_limit_range';
  end;
  select count(*) into n from audit_log where action='settings.updated' and xmin::text::bigint = txid_current();
  if n <> 2 then raise exception 'FAIL rejected write left an audit row (%)', n; end if;
  -- 4 delete: one row with the effective limit
  delete from platform_settings where key = 'platform';
  select count(*) into n from audit_log where action='settings.updated' and xmin::text::bigint = txid_current();
  select (details->>'freePlanMonthlyOrders')::int into last_lim from audit_log where action='settings.updated' and xmin::text::bigint = txid_current() order by id desc limit 1;
  if n <> 3 or last_lim <> 50 then raise exception 'FAIL delete: total rows %, limit %', n, last_lim; end if;
  raise notice 'PASS delete audited once (effective limit 50)';
end $$;
rollback;
select 'limit_after_rollback', value ->> 'freePlanMonthlyOrders' from platform_settings where key = 'platform';
select 'audit_function_has_single_writer', (select count(*) from pg_proc where proname='admin_update_settings' and prosrc ilike '%audit_log%') = 0 as admin_rpc_no_own_insert;

-- 5 (0144, NOT RUN inside this probe): trusted_actor() on the admin path.
-- This probe runs as one direct session, so it can only show the null side of the
-- gate (steps 1-2 above: a direct edit, even with a forged claim, records actor
-- null). The other side -- an admin write through PostgREST attributing the real
-- admin -- needs the authenticator session, which this file does not create, so
-- these two selects are written out here and NOT executed by the probe. Run them
-- by hand after 0144 lands:
--   (a) inside a session with session_user = 'authenticator' carrying the admin's
--       claims (the admin_update_settings call through PostgREST):
--       select public.trusted_actor();  -- must equal the admin id (auth.uid())
--   (b) inside a direct session (this probe's session: session_user is not
--       authenticator, even with the admin's claim set):
--       select public.trusted_actor();  -- must be null
-- The live admin half (a) is an owner-only run: it needs the admin account with
-- TOTP (assert_admin_aal2), then the new settings.updated row is read back through
-- admin_audit_log. Until that run exists, 0144's admin side is unproven on
-- production; this probe still proves the direct side (forged claims stay null).
