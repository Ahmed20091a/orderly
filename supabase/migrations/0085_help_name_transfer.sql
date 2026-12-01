-- 0085: the support display name is a per-reply choice again (owner decision 2026-12-01:
-- the "الرد باسم" field must work, any name). When the name changes mid-conversation the
-- visitor sees a centered system line "تم تحويلك إلى <name>" inside the SAME conversation:
-- nothing closes, nothing new opens. Audit rows keep their labels as before.

-- 1. A system message kind. It is visitor-visible (unlike 'note') and staff-side (it never
--    reopens a ticket or counts as an unanswered visitor line).
alter table public.help_messages drop constraint if exists help_messages_author_check;
alter table public.help_messages add constraint help_messages_author_check
  check (author in ('merchant', 'admin', 'assistant', 'note', 'system'));

create or replace function public.help_touch_ticket()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.help_tickets
     set last_message_at = new.created_at,
         updated_at = now(),
         status = case when new.author in ('admin', 'assistant', 'note', 'system') then status else 'waiting_support' end,
         unread_for_admin = case when new.author = 'merchant' then unread_for_admin + 1 else 0 end
   where id = new.ticket_id;
  return new;
end;
$$;

-- 2. The transfer line itself, shared by both reply entry points: insert a system message
--    when the new label differs from the latest staff label on the ticket.
create or replace function public.help_insert_transfer_if_renamed(p_ticket uuid, p_label text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_current text;
begin
  if p_label is null or btrim(p_label) = '' then return; end if;
  select m.author_label into v_current
    from public.help_messages m
   where m.ticket_id = p_ticket and m.author in ('admin', 'assistant') and m.author_label is not null
   order by m.created_at desc limit 1;
  if v_current is not null and v_current <> p_label then
    insert into public.help_messages (ticket_id, author, author_label, body)
    values (p_ticket, 'system', null, 'تم تحويلك إلى ' || p_label);
  end if;
end $$;
revoke all on function public.help_insert_transfer_if_renamed(uuid, text) from public, anon, authenticated;

-- 3. Both reply entry points run the transfer check before the reply.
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

  perform public.help_insert_transfer_if_renamed(p_ticket, v_label);

  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, 'admin', v_label, v_body)
  returning id into v_id;

  insert into public.audit_log (action, target_type, target_id, details)
  values ('help.staff_reply', 'help_ticket', p_ticket, jsonb_build_object('label', v_label));

  return v_id;
end $$;

create or replace function public.help_admin_reply(p_ticket uuid, p_body text, p_label text default null, p_author text default 'admin')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $function$
declare v_body text := btrim(coalesce(p_body, '')); v_author text := coalesce(p_author, 'admin');
begin
  perform public.assert_admin_aal2();
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  if v_author not in ('admin', 'assistant') then raise exception 'invalid_author'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket) then raise exception 'not_found'; end if;
  perform public.help_insert_transfer_if_renamed(p_ticket, nullif(left(btrim(coalesce(p_label, '')), 60), ''));
  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, v_author, nullif(left(btrim(coalesce(p_label, '')), 60), ''), v_body);
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help.admin_reply', auth.uid(), 'help_ticket', p_ticket::text, jsonb_build_object('author', v_author));
  return jsonb_build_object('ok', true);
end;
$function$;
revoke all on function public.help_admin_reply(uuid, text, text, text) from public, anon;
grant execute on function public.help_admin_reply(uuid, text, text, text) to authenticated;

-- 4. Ending a conversation is an explicit admin act with a closing line the visitor can
--    read (owner decision 2026-12-01): the admin writes the text (default
--    "تم إنهاء المحادثة" in the UI), it lands as a system line, and the ticket closes.
--    Nothing auto-closes.
create or replace function public.help_admin_end(p_ticket uuid, p_text text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_text text := btrim(coalesce(p_text, ''));
begin
  perform public.assert_admin_aal2();
  if char_length(v_text) < 1 or char_length(v_text) > 200 then raise exception 'invalid_body'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket and status <> 'closed') then raise exception 'not_found'; end if;
  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, 'system', null, v_text);
  update public.help_tickets set status = 'closed', updated_at = now() where id = p_ticket;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help.ticket_status', auth.uid(), 'help_ticket', p_ticket::text, jsonb_build_object('status', 'closed'));
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_admin_end(uuid, text) from public, anon;
grant execute on function public.help_admin_end(uuid, text) to authenticated;
