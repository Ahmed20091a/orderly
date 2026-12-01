-- Help desk: admin closes or renews a conversation; closed tickets reject new visitor messages.

create or replace function public.help_admin_set_status(p_ticket uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_status, '') not in ('waiting_support', 'answered', 'closed') then raise exception 'invalid_status'; end if;
  update public.help_tickets set status = p_status, updated_at = now() where id = p_ticket;
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_admin_set_status(uuid, text) from public, anon;
grant execute on function public.help_admin_set_status(uuid, text) to authenticated;

-- A closed conversation is finished: the visitor's next message opens a new ticket instead.
create or replace function public.help_add_message(p_ticket uuid, p_claim text, p_body text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_ok boolean;
begin
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  select true into v_ok from public.help_tickets
   where id = p_ticket and claim_secret = coalesce(p_claim, '') and char_length(coalesce(p_claim, '')) >= 32
     and status <> 'closed';
  if not found then return null; end if;

  insert into public.help_messages (ticket_id, author, body) values (p_ticket, 'merchant', v_body);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_add_message(uuid, text, text) from public, anon, authenticated;
grant execute on function public.help_add_message(uuid, text, text) to service_role;
