-- A support reply no longer finishes a ticket. Only the admin's explicit "خلصت المحادثة"
-- button (help_admin_set_status -> 'answered') moves a ticket to done. A new message from the
-- customer or merchant puts a done ticket back to 'waiting_support'. Notes and staff replies
-- leave the status exactly as it is.
create or replace function public.help_touch_ticket()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.help_tickets
     set last_message_at = new.created_at,
         updated_at = now(),
         status = case when new.author in ('admin', 'assistant', 'note') then status else 'waiting_support' end,
         unread_for_admin = case when new.author = 'merchant' then unread_for_admin + 1 else 0 end
   where id = new.ticket_id;
  return new;
end;
$$;
