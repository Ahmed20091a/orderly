-- Help desk admin list: who is writing. A signed-in ticket owner is a merchant (has a store
-- account) or a registered customer; a ticket with no account is an unregistered visitor.
create or replace function public.help_list_tickets(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_out jsonb;
begin
  perform public.assert_admin_aal2();
  select coalesce(jsonb_agg(row_json order by last_at desc), '[]'::jsonb) into v_out from (
    select t.last_message_at as last_at,
           jsonb_build_object(
             'id', t.id, 'name', t.name, 'phone', t.phone, 'topic', t.topic, 'status', t.status,
             'last_message_at', t.last_message_at, 'unread', t.unread_for_admin,
             'writer', case
               when t.user_id is null then 'visitor'
               when exists (select 1 from public.sellers s where s.id = t.user_id) then 'merchant'
               when exists (select 1 from public.customers c where c.id = t.user_id) then 'customer'
               else 'visitor' end,
             'messages', coalesce((
               select jsonb_agg(jsonb_build_object('author', m.author, 'label', m.author_label, 'body', m.body, 'at', m.created_at) order by m.created_at)
                 from public.help_messages m where m.ticket_id = t.id), '[]'::jsonb)
           ) as row_json
      from public.help_tickets t
     order by t.last_message_at desc
     limit greatest(1, least(coalesce(p_limit, 50), 100))
  ) s;
  return v_out;
end;
$$;
revoke all on function public.help_list_tickets(integer) from public, anon;
grant execute on function public.help_list_tickets(integer) to authenticated;
