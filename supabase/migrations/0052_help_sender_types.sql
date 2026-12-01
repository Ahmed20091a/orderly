-- Staff sender types: a human admin and the assistant answer from the same inbox but are stored
-- as different sender types. The display name stays a label only (author_label), picked per
-- conversation and kept stable within it by the admin UI.
alter table public.help_messages drop constraint if exists help_messages_author_check;
alter table public.help_messages add constraint help_messages_author_check check (author in ('merchant', 'admin', 'assistant', 'note'));

-- The trigger treats assistant replies like admin replies: the ticket is answered.
create or replace function public.help_touch_ticket() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.help_tickets
     set last_message_at = new.created_at,
         updated_at = now(),
         status = case when new.author in ('admin', 'assistant') then 'answered' when new.author = 'note' then status else 'waiting_support' end,
         unread_for_admin = case when new.author = 'merchant' then unread_for_admin + 1 else 0 end
   where id = new.ticket_id;
  return new;
end;
$$;
revoke all on function public.help_touch_ticket() from public, anon, authenticated;

create or replace function public.help_admin_reply(p_ticket uuid, p_body text, p_label text default null, p_author text default 'admin')
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_body text := btrim(coalesce(p_body, ''));
begin
  perform public.assert_admin_aal2();
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  if coalesce(p_author, 'admin') not in ('admin', 'assistant') then raise exception 'invalid_author'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket) then raise exception 'not_found'; end if;
  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, coalesce(p_author, 'admin'), nullif(left(btrim(coalesce(p_label, '')), 60), ''), v_body);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_admin_reply(uuid, text, text, text) from public, anon;
grant execute on function public.help_admin_reply(uuid, text, text, text) to authenticated;
