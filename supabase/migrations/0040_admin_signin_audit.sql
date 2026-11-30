-- Admin sign-in audit. A verified emailed code writes one audit row (action admin.signed_in, method email_code).
-- Same sanitizer as 0006 plus the new action. Mirror: src/lib/audit-details.ts
create or replace function public.audit_log_sanitize() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'admin.signed_in', 'settings.updated', 'seller.status_changed', 'audit.purged') then
    raise exception 'audit_action_not_allowed';
  end if;
  -- round 4: an empty object is rejected too (the key loop below would otherwise check nothing)
  if new.details is null or jsonb_typeof(new.details) <> 'object' or new.details = '{}'::jsonb then
    raise exception 'audit_details_rejected';
  end if;

  -- target shape
  if new.action in ('admin.bootstrap', 'admin.signed_in') then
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
      when new.action = 'admin.signed_in' and k = 'method' then v = '"email_code"'::jsonb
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

create or replace function public.admin_verify_email_code(p_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.admin_email_codes%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  select * into c from public.admin_email_codes
    where user_id = auth.uid() and session_id = public.admin_session_id() for update;
  if not found or c.verified_at is not null then return 'no_code'; end if;
  if c.expires_at < now() then return 'expired'; end if;
  if c.attempts >= 5 then return 'locked'; end if;
  if sha256(convert_to(c.code_hash, 'utf8')) = sha256(convert_to(p_hash, 'utf8')) then
    update public.admin_email_codes set verified_at = now(), attempts = attempts + 1
      where user_id = c.user_id and session_id = c.session_id;
    insert into public.audit_log (action, actor_id, target_type, target_id, details)
      values ('admin.signed_in', auth.uid(), 'admin', auth.uid()::text, '{"method":"email_code"}'::jsonb);
    return 'ok';
  end if;
  update public.admin_email_codes set attempts = attempts + 1 where user_id = c.user_id and session_id = c.session_id;
  return 'wrong';
end;
$$;
revoke all on function public.admin_verify_email_code(text) from public, anon;
grant execute on function public.admin_verify_email_code(text) to authenticated;
