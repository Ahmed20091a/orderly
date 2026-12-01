-- A ticket's first message already increments unread_for_admin through the trigger;
-- starting the column at 1 double-counted it.
alter table public.help_tickets alter column unread_for_admin set default 0;
