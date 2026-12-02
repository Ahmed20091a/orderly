-- 0106: admin "end conversation" deletes permanently, same rule as the visitor's end button.
-- Owner decision (2026-12-02): "delete permanently right after chat ends" applies to BOTH ends.
-- The final message text is preserved in the audit record (name, message count, final text),
-- so a dispute trail exists without retaining the conversation itself.

create or replace function public.help_admin_end(p_ticket uuid, p_text text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_text text := btrim(coalesce(p_text, ''));
  v_name text;
  v_messages bigint;
begin
  perform public.assert_admin_aal2();
  if char_length(v_text) < 1 or char_length(v_text) > 200 then raise exception 'invalid_body'; end if;
  select t.name, (select count(*) from public.help_messages m where m.ticket_id = t.id)
    into v_name, v_messages
  from public.help_tickets t where t.id = p_ticket and t.status <> 'closed';
  if not found then raise exception 'not_found'; end if;
  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, 'system', null, v_text);
  delete from public.help_tickets where id = p_ticket;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('help_ticket.deleted', auth.uid(), 'help_tickets', p_ticket::text,
          jsonb_build_object('name', left(coalesce(v_name, ''), 80), 'messages', v_messages + 1, 'final', v_text));
  return jsonb_build_object('ok', true);
end;
$function$;

-- Audit allowlist: help_ticket.deleted may now carry the closing text ('final', <= 200 chars).
create or replace function public.audit_log_sanitize()
 returns trigger
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'admin.signed_in', 'settings.updated', 'seller.status_changed', 'audit.purged', 'help_ticket.deleted', 'help.staff_reply', 'help.admin_reply', 'help.admin_note', 'help.ticket_status', 'payment.exception_reviewed', 'google.rotation_failed', 'order.paid_cancelled', 'order.replacement_created', 'seller_plan.activated', 'seller_plan.revoked') then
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
  elsif new.action = 'payment.exception_reviewed' then
    ok := new.target_type is not distinct from 'order_payment' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action = 'google.rotation_failed' then
    ok := new.target_type is not distinct from 'user' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action in ('help.admin_reply', 'help.admin_note', 'help.ticket_status') then
    ok := new.target_type is not distinct from 'help_ticket' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action in ('order.paid_cancelled', 'order.replacement_created') then
    ok := new.target_type is not distinct from 'order' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
  elsif new.action in ('seller_plan.activated', 'seller_plan.revoked') then
    ok := new.target_type is not distinct from 'sellers' and coalesce(new.target_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', false);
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
      when new.action = 'help_ticket.deleted' and k = 'final' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 1 and 200
      when new.action = 'help.staff_reply' and k = 'label' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 2 and 60
      when new.action = 'help.admin_reply' and k = 'author' then v in ('"admin"'::jsonb, '"assistant"'::jsonb)
      when new.action = 'help.admin_note' and k = 'length' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,4}$'
      when new.action = 'help.ticket_status' and k = 'status' then v in ('"waiting_support"'::jsonb, '"answered"'::jsonb, '"closed"'::jsonb)
      when new.action = 'payment.exception_reviewed' and k = 'state' then v in ('"refund_requested"'::jsonb, '"refunded"'::jsonb, '"kept"'::jsonb)
      when new.action = 'google.rotation_failed' and k = 'reason' then v in ('"rotation_failed"'::jsonb, '"cleanup_failed"'::jsonb)
      when new.action = 'order.paid_cancelled' and k = 'from_status' then v::text in ('"new"', '"confirmed"', '"preparing"', '"shipped"', '"delivered"', '"cancelled"', '"returned"')
      when new.action = 'order.paid_cancelled' and k = 'payment_status' then v::text in ('"paid"', '"refunded"')
      when new.action = 'order.paid_cancelled' and k = 'note' then jsonb_typeof(v) = 'string' and char_length(v #>> '{}') between 1 and 200
      when new.action = 'order.replacement_created' and k = 'reason' then v in ('"wrong_order"'::jsonb, '"wrong_tracking"'::jsonb, '"damaged"'::jsonb, '"other"'::jsonb)
      when new.action = 'order.replacement_created' and k = 'original' then jsonb_typeof(v) = 'string' and v #>> '{}' ~ '^[0-9a-f]{8}$'
      when new.action = 'seller_plan.activated' and k = 'monthly_limit' then jsonb_typeof(v) = 'number' and v::text ~ '^[0-9]{1,6}$' and v::text::integer between 1 and 100000
      when new.action = 'seller_plan.activated' and k = 'expires_at' then (jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= 40) or jsonb_typeof(v) = 'null'
      when new.action = 'seller_plan.revoked' and k = 'revoked' then v = 'true'::jsonb
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'audit_details_rejected';
    end if;
  end loop;
  return new;
end;
$function$;
