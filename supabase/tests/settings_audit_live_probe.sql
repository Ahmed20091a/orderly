-- Real-database probe: a direct edit of platform_settings now writes an audit_log row. Rolled back, outcomes asserted.
-- Usage: psql -v ON_ERROR_STOP=1 -f supabase/tests/settings_audit_live_probe.sql
begin;
do $$
declare before_n int; after_n int; old_v jsonb; last_lim int; last_actor uuid;
begin
  select value into old_v from platform_settings where key = 'platform';
  select count(*) into before_n from audit_log where action = 'settings.updated';
  update platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '75') where key = 'platform';
  select count(*) into after_n from audit_log where action = 'settings.updated';
  if after_n <> before_n + 1 then raise exception 'FAIL: a direct settings edit must write exactly one audit row (before %, after %)', before_n, after_n; end if;
  select (details ->> 'freePlanMonthlyOrders')::int, actor_id into last_lim, last_actor from audit_log where action = 'settings.updated' order by created_at desc, id desc limit 1;
  if last_lim <> 75 or last_actor is not null then raise exception 'FAIL: audit row must carry the new limit 75 and actor_id null (got %, %)', last_lim, last_actor; end if;
  raise notice 'PASS direct settings edit is audited (new limit 75, actor_id null = direct database change)';
  update platform_settings set value = old_v where key = 'platform';
end $$;
rollback;
select 'limit_after_rollback', value ->> 'freePlanMonthlyOrders' from platform_settings where key = 'platform';
