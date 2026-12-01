-- Reviewer round: four hardening fixes, all verified against the live function bodies.
--
-- 1. assert_admin_aal2 cast a missing or malformed session_id claim straight to uuid, so a token
--    without that claim raised a raw invalid_text_representation error instead of a clean denial.
--    The claim is now validated as text first and every failure path raises the same clean codes.
-- 2. help_add_message checked the ticket and then inserted, so a close landing in between still
--    accepted a merchant message and the touch trigger reopened the closed ticket. The ticket row
--    is now locked and re-checked in the same transaction.
-- 3. set_google_rotation(pending => true) reset claimed_at on every call, which let a second caller
--    steal a live claim from the OAuth callback mid-rotation. A live claim is now preserved.
-- 4. Support replies were written straight into help_messages by the support desk, with no audit
--    trail and no single entry point. help_staff_reply is that entry point: it validates the label
--    and body, inserts the reply and records help.staff_reply in the audit log.

create or replace function public.assert_admin_aal2()
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_sid text := coalesce(auth.jwt() ->> 'session_id', '');
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if v_sid !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'not_authenticated';
  end if;
  if not exists (select 1 from auth.sessions where id = v_sid::uuid and user_id = auth.uid()) then
    raise exception 'not_authenticated';
  end if;
  if not public.is_admin() then
    raise exception 'forbidden';
  end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' and not public.admin_email_verified() then
    raise exception 'mfa_required';
  end if;
end $$;

create or replace function public.help_add_message(p_ticket uuid, p_claim text, p_body text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_status text;
begin
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  select status into v_status from public.help_tickets
   where id = p_ticket and claim_secret = coalesce(p_claim, '') and char_length(coalesce(p_claim, '')) >= 32
   for update;
  if not found or v_status = 'closed' then return null; end if;

  insert into public.help_messages (ticket_id, author, body) values (p_ticket, 'merchant', v_body);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.set_google_rotation(p_user uuid, p_pending boolean) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_pending then
    insert into public.google_rotation_marker (user_id) values (p_user)
    on conflict (user_id) do update set claimed_at = case
      when public.google_rotation_marker.claimed_at is null
        or public.google_rotation_marker.claimed_at < now() - interval '15 minutes' then null
      else public.google_rotation_marker.claimed_at end;
    return exists (select 1 from public.google_rotation_marker where user_id = p_user);
  else
    delete from public.google_rotation_marker where user_id = p_user;
    return not exists (select 1 from public.google_rotation_marker where user_id = p_user);
  end if;
end $$;

-- One entry point for a support reply, with an audit trail.
create or replace function public.help_staff_reply(p_ticket uuid, p_label text, p_body text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_label text := btrim(coalesce(p_label, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  if char_length(v_label) < 2 or char_length(v_label) > 60 then raise exception 'invalid_label'; end if;
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket and status <> 'closed') then
    raise exception 'ticket_not_open';
  end if;

  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, 'admin', v_label, v_body)
  returning id into v_id;

  insert into public.audit_log (action, target_type, target_id, details)
  values ('help.staff_reply', 'help_ticket', p_ticket, jsonb_build_object('label', v_label));

  return v_id;
end $$;

revoke all on function public.help_staff_reply(uuid, text, text) from public, anon, authenticated;
grant execute on function public.help_staff_reply(uuid, text, text) to service_role;

-- The audit log only accepts known actions; add the staff reply one with its own shape.
create or replace function public.audit_log_sanitize() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'settings.updated', 'seller.status_changed', 'audit.purged', 'help.staff_reply') then
    raise exception 'audit_action_not_allowed';
  end if;
  if new.details is null or jsonb_typeof(new.details) <> 'object' then
    raise exception 'audit_details_rejected';
  end if;

  if new.action = 'admin.bootstrap' then
    ok := new.target_type = 'admin' and new.target_id ~ '^[0-9a-f-]{36}$';
  elsif new.action = 'settings.updated' then
    ok := new.target_type = 'platform_settings' and new.target_id = 'platform';
  elsif new.action = 'seller.status_changed' then
    ok := new.target_type = 'seller' and new.target_id ~ '^[0-9a-f-]{36}$';
  elsif new.action = 'help.staff_reply' then
    ok := new.target_type = 'help_ticket' and new.target_id ~ '^[0-9a-f-]{36}$';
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
      when new.action = 'help.staff_reply' and k = 'label' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 2 and 60
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'audit_details_rejected';
    end if;
  end loop;
  return new;
end;
$$;
