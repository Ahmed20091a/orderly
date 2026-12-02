-- Round 40: a failed audit write must abort the order change.
-- Before: audit_order_change() wrapped its insert in "exception when others then null", so an audit failure was
-- swallowed and the delete or edit went through with no audit row. The other order audit triggers
-- (orders_paid_cancel_audit, orders_payment_transition_audit) already fail closed. This one now does too.
-- The trigger is AFTER UPDATE OR DELETE FOR EACH ROW, so a raised error rolls back the whole statement,
-- including the order change itself, in the same transaction.
-- Compatible with the deployed code in both directions: no table, column or call signature changes. The audit
-- rows written are exactly the same as before (same action names, same details keys).
create or replace function public.audit_order_change()
 returns trigger
 language plpgsql
 security definer
 set search_path = pg_catalog, public, pg_temp
as $function$
declare
  changed text[] := '{}';
  actor uuid := auth.uid();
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
  return new;
end;
$function$;
