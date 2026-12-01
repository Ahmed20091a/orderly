-- Lets the admin mark a help ticket as read when they open it. Same access model as the other
-- admin help functions: the caller must pass assert_admin_aal2() inside the database.
create or replace function public.help_admin_mark_read(p_ticket uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  update public.help_tickets set unread_for_admin = 0 where id = p_ticket;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_admin_mark_read(uuid) from public, anon;
grant execute on function public.help_admin_mark_read(uuid) to authenticated;
