
-- Per-seller audit of order edits and deletions. Adds audit_log rows only, so it is safe with the deployed code in both
-- directions. No customer phone, name or address is copied: only which fields changed. target_id is the order uuid.
CREATE OR REPLACE FUNCTION public.audit_log_sanitize()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'admin.signed_in', 'settings.updated', 'seller.status_changed', 'audit.purged', 'help_ticket.deleted', 'help.staff_reply', 'help.admin_reply', 'help.admin_note', 'help.ticket_status', 'payment.exception_reviewed', 'google.rotation_failed', 'order.paid_cancelled', 'order.payment_transition', 'order.refund_state', 'order.replacement_created', 'order.deleted', 'order.edited', 'seller_plan.activated', 'seller_plan.revoked') then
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
  elsif new.action in ('order.paid_cancelled', 'order.payment_transition', 'order.refund_state', 'order.replacement_created', 'order.deleted', 'order.edited') then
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
      when new.action = 'order.payment_transition' and k = 'from_payment' then v::text in ('"unpaid"', '"partial"', '"paid"', '"refunded"')
      when new.action = 'order.payment_transition' and k = 'to_payment' then v::text in ('"unpaid"', '"partial"', '"paid"', '"refunded"')
      when new.action = 'order.refund_state' and k = 'state' then v in ('"completed"'::jsonb, '"failed"'::jsonb)
      when new.action = 'order.replacement_created' and k = 'reason' then v in ('"wrong_order"'::jsonb, '"wrong_tracking"'::jsonb, '"damaged"'::jsonb, '"other"'::jsonb)
      when new.action = 'order.replacement_created' and k = 'original' then jsonb_typeof(v) = 'string' and v #>> '{}' ~ '^[0-9a-f]{8}$'
      when new.action in ('order.deleted', 'order.edited') and k = 'seller' then jsonb_typeof(v) = 'string' and v #>> '{}' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      when new.action = 'order.deleted' and k = 'status' then v::text in ('"new"', '"confirmed"', '"preparing"', '"shipped"', '"delivered"', '"cancelled"', '"returned"')
      when new.action = 'order.deleted' and k = 'total' then jsonb_typeof(v) = 'number'
      when new.action = 'order.edited' and k = 'fields' then jsonb_typeof(v) = 'array' and jsonb_array_length(v) between 1 and 4 and not exists (select 1 from jsonb_array_elements(v) e where e not in ('"customer_name"'::jsonb, '"customer_phone"'::jsonb, '"customer_address"'::jsonb, '"total"'::jsonb))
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
end $function$;

create or replace function public.audit_order_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  changed text[] := '{}';
  actor uuid := auth.uid();
begin
  begin
    if tg_op = 'DELETE' then
      insert into public.audit_log (action, actor_id, target_type, target_id, details)
      values ('order.deleted', actor, 'order', old.id::text,
              jsonb_build_object('seller', old.seller_id::text, 'status', old.status, 'total', old.total));
      return old;
    end if;
    if new.customer_name is distinct from old.customer_name then changed := array_append(changed, 'customer_name'); end if;
    if new.customer_phone is distinct from old.customer_phone then changed := array_append(changed, 'customer_phone'); end if;
    if new.customer_address is distinct from old.customer_address then changed := array_append(changed, 'customer_address'); end if;
    if new.total is distinct from old.total then changed := array_append(changed, 'total'); end if;
    -- only a signed-in person's edit is an edit; the system's own total calculation when an order is created has no actor
    if actor is not null and array_length(changed, 1) is not null then
      insert into public.audit_log (action, actor_id, target_type, target_id, details)
      values ('order.edited', actor, 'order', new.id::text,
              jsonb_build_object('seller', new.seller_id::text, 'fields', to_jsonb(changed)));
    end if;
  exception when others then
    null; -- an audit failure must never block the seller's work
  end;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists orders_audit_change on public.orders;
create trigger orders_audit_change
after update or delete on public.orders
for each row execute function public.audit_order_change();
