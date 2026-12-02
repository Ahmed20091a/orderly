-- Support-chat lifecycle (owner ask, 2 Dec 2026): a finished conversation ends itself after
-- a quiet window, ended conversations are deleted for good after a retention window
-- (messages included, they cascade), and a visitor can delete their own ended conversation
-- from the chat list. No ended chats are left visible anywhere afterwards.
--
-- Windows (reported to the owner for confirmation): a conversation ends itself when support
-- answered and the visitor stayed silent for 24 hours; an ended conversation is permanently
-- deleted 3 days after it ended.

-- The visitor deletes their OWN ended conversation; the claim secret is the proof of ownership.
create or replace function public.help_visitor_delete(p_ticket uuid, p_claim text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.help_tickets
   where id = p_ticket and claim_secret = coalesce(p_claim, '') and char_length(coalesce(p_claim, '')) >= 32
     and status = 'closed';
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_visitor_delete(uuid, text) from public, anon, authenticated;
grant execute on function public.help_visitor_delete(uuid, text) to service_role;

-- Daily sweep, called by the cron route with the service role. Auto-end touches only
-- answered conversations (an unanswered visitor never loses their ticket), and every
-- permanent delete lands in the audit log with the same strict shape as an admin delete.
create or replace function public.help_sweep()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ended int := 0;
  v_deleted int := 0;
begin
  with stale as (
    update public.help_tickets t set status = 'closed', updated_at = now()
     where t.status = 'answered'
       and (select max(m.created_at) from public.help_messages m where m.ticket_id = t.id) < now() - interval '24 hours'
    returning t.id
  ), lines as (
    insert into public.help_messages (ticket_id, author, author_label, body)
    select id, 'system', null, 'تم الانتهاء من المحادثة وشكرا لتواصلك معنا' from stale
    returning ticket_id
  )
  select count(*) into v_ended from lines;

  with doomed as (
    select t.id, left(coalesce(t.name, ''), 80) as name,
           (select count(*) from public.help_messages m where m.ticket_id = t.id) as msgs
      from public.help_tickets t
     where t.status = 'closed' and t.updated_at < now() - interval '3 days'
  ), gone as (
    delete from public.help_tickets t using doomed d where t.id = d.id returning t.id
  ), audited as (
    insert into public.audit_log (action, actor_id, target_type, target_id, details)
    select 'help_ticket.deleted', null, 'help_tickets', d.id::text,
           jsonb_build_object('name', d.name, 'messages', d.msgs)
      from doomed d join gone g on g.id = d.id
    returning target_id
  )
  select count(*) into v_deleted from audited;

  return jsonb_build_object('ended', v_ended, 'deleted', v_deleted);
end;
$$;
revoke all on function public.help_sweep() from public, anon, authenticated;
grant execute on function public.help_sweep() to service_role;
