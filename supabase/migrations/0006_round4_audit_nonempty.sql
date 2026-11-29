-- Round 4: reject empty audit details.
-- The 0005 trigger looped over the keys of details, so '{}' passed with zero checks.
-- Same function as 0005 plus an explicit empty-object rejection. (Mirror: src/lib/audit-details.ts)
create or replace function public.audit_log_sanitize() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'settings.updated', 'seller.status_changed', 'audit.purged') then
    raise exception 'audit_action_not_allowed';
  end if;
  -- round 4: an empty object is rejected too (the key loop below would otherwise check nothing)
  if new.details is null or jsonb_typeof(new.details) <> 'object' or new.details = '{}'::jsonb then
    raise exception 'audit_details_rejected';
  end if;

  -- target shape
  if new.action = 'admin.bootstrap' then
    ok := new.target_type = 'admin' and new.target_id ~ '^[0-9a-f-]{36}$';
  elsif new.action = 'settings.updated' then
    ok := new.target_type = 'platform_settings' and new.target_id = 'platform';
  elsif new.action = 'seller.status_changed' then
    ok := new.target_type = 'seller' and new.target_id ~ '^[0-9a-f-]{36}$';
  else
    ok := new.target_type = 'audit_log' and new.target_id is null;
  end if;
  if not ok then raise exception 'audit_target_rejected'; end if;

  for k, v in select key, value from jsonb_each(new.details) loop
    ok := case
      when new.action = 'admin.bootstrap' and k = 'method' then v = '"bootstrap_token"'::jsonb
      when new.action = 'settings.updated' and k = 'freePlanMonthlyOrders' then
        jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,5}$'
        and v::text::integer between public.free_plan_limit_min() and public.free_plan_limit_max()
      when new.action = 'settings.updated' and k = 'maintenanceMode' then jsonb_typeof(v) = 'boolean'
      when new.action = 'seller.status_changed' and k = 'status' then v in ('"active"'::jsonb, '"suspended"'::jsonb)
      when new.action = 'audit.purged' and k = 'removed' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,15}$'
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'audit_details_rejected';
    end if;
  end loop;
  return new;
end;
$$;
