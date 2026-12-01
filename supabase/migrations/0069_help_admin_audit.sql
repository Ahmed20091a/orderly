-- 0069: an admin acting on a help ticket from the panel is recorded in the audit log.
-- Until now only the service-role staff-reply path wrote an entry (help.staff_reply); an admin reply, an internal
-- note and a status change left no trace of who did it. Three narrow actions are added with fixed shapes: the writer
-- type, the note length and the new status. No free text and no personal data, same rule as the rest of the log.
-- (Mirror: src/lib/audit-details.ts)

create or replace function public.audit_log_sanitize() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'admin.signed_in', 'settings.updated', 'seller.status_changed', 'audit.purged', 'help_ticket.deleted', 'help.staff_reply', 'help.admin_reply', 'help.admin_note', 'help.ticket_status') then
    raise exception 'audit_action_not_allowed';
  end if;
  -- round 4: an empty object is rejected too (the key loop below would otherwise check nothing)
  if new.details is null or jsonb_typeof(new.details) <> 'object' or new.details = '{}'::jsonb then
    raise exception 'audit_details_rejected';
  end if;

  -- target shape
  if new.action in ('admin.bootstrap', 'admin.signed_in') then
    ok := new.target_type is not distinct from 'admin' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'settings.updated' then
    ok := new.target_type is not distinct from 'platform_settings' and new.target_id is not distinct from 'platform';
  elsif new.action = 'seller.status_changed' then
    ok := new.target_type is not distinct from 'seller' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'help_ticket.deleted' then
    ok := new.target_type is not distinct from 'help_tickets' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'help.staff_reply' then
    ok := new.target_type is not distinct from 'help_ticket' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action in ('help.admin_reply', 'help.admin_note', 'help.ticket_status') then
    ok := new.target_type is not distinct from 'help_ticket' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  else
    ok := new.target_type is not distinct from 'audit_log' and new.target_id is null;
  end if;
  if not coalesce(ok, false) then raise exception 'audit_target_rejected'; end if;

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
      when new.action = 'help_ticket.deleted' and k = 'name' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= 80
      when new.action = 'help_ticket.deleted' and k = 'messages' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,10}$'
      when new.action = 'help.staff_reply' and k = 'label' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 2 and 60
      when new.action = 'help.admin_reply' and k = 'author' then v in ('"admin"'::jsonb, '"assistant"'::jsonb)
      when new.action = 'help.admin_note' and k = 'length' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,4}$'
      when new.action = 'help.ticket_status' and k = 'status' then v in ('"waiting_support"'::jsonb, '"answered"'::jsonb, '"closed"'::jsonb)
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'audit_details_rejected';
    end if;
  end loop;
  return new;
end;
$$;

create or replace function public.help_admin_reply(p_ticket uuid, p_body text, p_label text default null, p_author text default 'admin')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_body text := btrim(coalesce(p_body, '')); v_author text := coalesce(p_author, 'admin');
begin
  perform public.assert_admin_aal2();
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  if v_author not in ('admin', 'assistant') then raise exception 'invalid_author'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket) then raise exception 'not_found'; end if;
  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, v_author, nullif(left(btrim(coalesce(p_label, '')), 60), ''), v_body);
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help.admin_reply', auth.uid(), 'help_ticket', p_ticket::text, jsonb_build_object('author', v_author));
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.help_admin_reply(uuid, text, text, text) from public, anon;
grant execute on function public.help_admin_reply(uuid, text, text, text) to authenticated;

create or replace function public.help_admin_note(p_ticket uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_body text := btrim(coalesce(p_body, ''));
begin
  perform public.assert_admin_aal2();
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket) then raise exception 'not_found'; end if;
  insert into public.help_messages (ticket_id, author, body) values (p_ticket, 'note', v_body);
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help.admin_note', auth.uid(), 'help_ticket', p_ticket::text, jsonb_build_object('length', char_length(v_body)));
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.help_admin_note(uuid, text) from public, anon;
grant execute on function public.help_admin_note(uuid, text) to authenticated;

create or replace function public.help_admin_set_status(p_ticket uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_status, '') not in ('waiting_support', 'answered', 'closed') then raise exception 'invalid_status'; end if;
  update public.help_tickets set status = p_status, updated_at = now() where id = p_ticket;
  if not found then raise exception 'not_found'; end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help.ticket_status', auth.uid(), 'help_ticket', p_ticket::text, jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.help_admin_set_status(uuid, text) from public, anon;
grant execute on function public.help_admin_set_status(uuid, text) to authenticated;
