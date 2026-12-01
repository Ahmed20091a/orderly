-- A closed conversation ends with a visible closing line in the thread, so the visitor and
-- the staff inbox both see the same ending. The visitor close (end conversation, idle
-- auto-close, or a "تمام خلاص" done signal) goes through help_close_ticket, so the line is
-- inserted there; the help_touch_ticket trigger keeps the closed status for 'system' rows.
create or replace function public.help_close_ticket(p_ticket uuid, p_claim text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.help_tickets set status = 'closed', updated_at = now()
   where id = p_ticket and claim_secret = coalesce(p_claim, '') and char_length(coalesce(p_claim, '')) >= 32
     and status <> 'closed';
  if not found then return null; end if;
  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, 'system', null, 'تم الانتهاء من المحادثة وشكرا لتواصلك معنا');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_close_ticket(uuid, text) from public, anon, authenticated;
grant execute on function public.help_close_ticket(uuid, text) to service_role;
