-- Admin-issued free replacement orders (owner decision 2026-12-01): the replacement is
-- tied to one original order, each original gets one replacement only, it carries no
-- amount, it never counts toward the monthly free order limit, and every step lands in
-- the audit log. Lookup is by the first 8+ hex chars of the tracking code.

alter table public.orders add column if not exists replacement_of uuid references public.orders (id);
alter table public.orders add column if not exists replacement_reason text;

-- One replacement per original order.
create unique index if not exists orders_replacement_of_key on public.orders (replacement_of) where replacement_of is not null;

-- A replacement is a real order source, and it keeps its accepted review state and its
-- (possibly storefront) customer link.
alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check check (source in ('manual', 'storefront', 'replacement'));
alter table public.orders drop constraint if exists orders_manual_is_accepted;
alter table public.orders add constraint orders_manual_is_accepted check (source in ('storefront', 'replacement') or (review_status = 'accepted' and customer_user_id is null));

-- Replacements never consume the monthly free order limit, in either direction.
create or replace function public.orders_before_insert() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  seller_status text;
  used integer;
  limit_count integer;
begin
  select status into seller_status from public.sellers where id = new.seller_id;
  if seller_status is null then raise exception 'seller_not_found'; end if;
  if seller_status <> 'active' then raise exception 'seller_suspended'; end if;
  if coalesce((select (value ->> 'maintenanceMode')::boolean
                 from public.platform_settings where key = 'platform'), false) then
    raise exception 'maintenance_mode';
  end if;

  if new.review_status = 'accepted' and new.replacement_of is null then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(new.seller_id::text));
    limit_count := public.free_plan_limit();
    select count(*) into used from public.orders
     where seller_id = new.seller_id and review_status = 'accepted'
       and replacement_of is null
       and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
       and status not in ('cancelled', 'returned');
    if new.status not in ('cancelled', 'returned') and used >= limit_count then
      raise exception 'free_plan_limit_reached';
    end if;
  end if;

  new.public_id := encode(gen_random_bytes(24), 'hex');
  return new;
end;
$$;

create or replace function public.orders_before_reopen() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  used integer;
begin
  if old.status in ('cancelled', 'returned') and new.status not in ('cancelled', 'returned')
     and old.replacement_of is null
     and old.created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(new.seller_id::text));
    select count(*) into used
      from public.orders
      where seller_id = new.seller_id
        and id <> new.id
        and replacement_of is null
        and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
        and status not in ('cancelled', 'returned');
    if used >= public.free_plan_limit() then
      raise exception 'free_plan_limit_reached';
    end if;
  end if;
  return new;
end;
$$;

-- Look up one order by the first 8+ hex chars of its tracking code, for the admin
-- replacement page. Admin + aal2 only.
create or replace function public.admin_lookup_order(p_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_order public.orders;
  v_count integer;
  v_replacement_id uuid;
  v_replacement_public text;
begin
  perform public.assert_admin_aal2();
  if v_code !~ '^[0-9a-f]{8,48}$' then raise exception 'invalid_code'; end if;
  select count(*) into v_count from public.orders where public_id like v_code || '%';
  if v_count = 0 then raise exception 'order_not_found'; end if;
  if v_count > 1 then raise exception 'code_too_short'; end if;
  select * into v_order from public.orders where public_id like v_code || '%';
  select o.id, o.public_id into v_replacement_id, v_replacement_public
    from public.orders o where o.replacement_of = v_order.id;
  return jsonb_build_object(
    'publicId', v_order.public_id,
    'storeName', (select s.store_name from public.sellers s where s.id = v_order.seller_id),
    'customerName', v_order.customer_name,
    'total', v_order.total,
    'status', v_order.status,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('name', i.name, 'quantity', i.quantity) order by i.position)
        from public.order_items i where i.order_id = v_order.id
    ), '[]'::jsonb),
    'replacedBy', v_replacement_public,
    'isReplacement', v_order.replacement_of is not null
  );
end $$;

-- Create the free replacement: same customer, address, store and items; total 0; fresh
-- tracking code; never counted in the monthly limit; audited.
create or replace function public.admin_create_replacement(p_code text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_orig public.orders;
  v_count integer;
  v_id uuid;
  v_public text;
begin
  perform public.assert_admin_aal2();
  if v_reason not in ('wrong_order', 'wrong_tracking', 'damaged', 'other') then raise exception 'invalid_reason'; end if;
  if v_code !~ '^[0-9a-f]{8,48}$' then raise exception 'invalid_code'; end if;
  select count(*) into v_count from public.orders where public_id like v_code || '%';
  if v_count = 0 then raise exception 'order_not_found'; end if;
  if v_count > 1 then raise exception 'code_too_short'; end if;
  select * into v_orig from public.orders where public_id like v_code || '%';
  if v_orig.replacement_of is not null then raise exception 'already_replacement'; end if;
  if coalesce(v_orig.review_status, 'accepted') <> 'accepted' then raise exception 'order_not_accepted'; end if;
  if exists (select 1 from public.orders o where o.replacement_of = v_orig.id) then raise exception 'already_replaced'; end if;

  insert into public.orders (
    seller_id, customer_name, customer_phone, customer_address, channel, notes,
    status, payment_status, payment_method, delivery_status, total,
    source, review_status, customer_user_id, governorate, shipping_fee, discount, coupon_code,
    replacement_of, replacement_reason
  ) values (
    v_orig.seller_id, v_orig.customer_name, v_orig.customer_phone, v_orig.customer_address, v_orig.channel,
    'بديل مجاني للطلب ' || left(v_orig.public_id, 8) || '. السبب: ' || v_reason,
    'new', 'paid', 'other', 'pending', 0,
    'replacement', 'accepted', v_orig.customer_user_id, v_orig.governorate, 0, 0, null,
    v_orig.id, v_reason
  ) returning id, public_id into v_id, v_public;

  insert into public.order_items (order_id, name, quantity, price, position)
  select v_id, i.name, i.quantity, i.price, i.position
    from public.order_items i where i.order_id = v_orig.id;

  insert into public.audit_log (action, target_type, target_id, details)
  values ('order.replacement_created', 'order', v_id,
          jsonb_build_object('reason', v_reason, 'original', left(v_orig.public_id, 8)));

  return jsonb_build_object('publicId', v_public);
end $$;

revoke all on function public.admin_lookup_order(text) from public, anon;
revoke all on function public.admin_create_replacement(text, text) from public, anon;
grant execute on function public.admin_lookup_order(text) to authenticated;
grant execute on function public.admin_create_replacement(text, text) to authenticated;

-- The audit sanitizer learns order.replacement_created (bounded keys only, same precedent).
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

  if new.action not in ('admin.bootstrap', 'admin.signed_in', 'settings.updated', 'seller.status_changed', 'audit.purged', 'help_ticket.deleted', 'help.staff_reply', 'help.admin_reply', 'help.admin_note', 'help.ticket_status', 'payment.exception_reviewed', 'google.rotation_failed', 'order.paid_cancelled', 'order.replacement_created') then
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
      else false
    end;
    if not coalesce(ok, false) then
      raise exception 'audit_details_rejected';
    end if;
  end loop;
  return new;
end;
$function$
