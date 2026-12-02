-- 0108: idempotent refund records for COD/manual refunds (reviewers' round, 2 Dec 2026).
-- Semantics: payment_status='refunded' is a LABEL; this table records the money side.
-- A record starts 'pending' (nothing returned yet) and only an explicit manual
-- confirmation moves it to 'completed' (or 'failed'); records never vanish.
-- Revenue counts an order until its refund record is 'completed'.

create table if not exists public.order_refunds (
  order_id uuid primary key references public.orders(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('full', 'partial')),
  state text not null default 'pending' check (state in ('pending', 'completed', 'failed')),
  reason text check (reason is null or char_length(btrim(reason)) between 1 and 200),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.order_refunds enable row level security;
-- merchants read their own orders' refund records; writes only through the definer paths below
create policy order_refunds_select_own on public.order_refunds for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.seller_id = auth.uid()));
revoke all on public.order_refunds from public, anon;
grant select on public.order_refunds to authenticated;

-- One record per order, created transactionally with the paid->refunded label change:
-- the primary key makes creation idempotent, including concurrent requests, and one
-- record with amount <= the order total means cumulative refunds can never exceed it.
create or replace function public.orders_refund_record() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') <> 'authenticated' then
    return new;
  end if;
  if new.payment_status = 'refunded' and old.payment_status is distinct from 'refunded' then
    insert into public.order_refunds (order_id, amount, method, state, created_by)
    values (old.id, old.total, 'full', 'pending', auth.uid())
    on conflict (order_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.orders_refund_record() from public, anon, authenticated;

drop trigger if exists orders_refund_record on public.orders;
create trigger orders_refund_record
  after update of payment_status on public.orders
  for each row execute function public.orders_refund_record();

-- The ONLY path that moves a refund record: the seller's explicit manual confirmation
-- (the real money return happens separately in Paymob or in cash; nothing here calls a
-- gateway). pending -> completed | failed; completed and failed are final.
create or replace function public.seller_mark_refund_state(p_order uuid, p_state text, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r public.order_refunds%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_state not in ('completed', 'failed') then raise exception 'invalid_refund_state'; end if;
  select * into r from public.order_refunds where order_id = p_order for update;
  if not found then raise exception 'refund_not_found'; end if;
  if not exists (select 1 from public.orders o where o.id = p_order and o.seller_id = auth.uid()) then
    raise exception 'forbidden';
  end if;
  if r.state <> 'pending' then raise exception 'refund_state_final'; end if;
  update public.order_refunds
    set state = p_state,
        reason = case when nullif(btrim(coalesce(p_reason, '')), '') is not null then left(btrim(p_reason), 200) else reason end,
        updated_at = now()
  where order_id = p_order;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('order.refund_state', auth.uid(), 'order', p_order::text, jsonb_build_object('state', p_state));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.seller_mark_refund_state(uuid, text, text) from public, anon;
grant execute on function public.seller_mark_refund_state(uuid, text, text) to authenticated;

-- sanitizer: allow the refund-state audit action
create or replace function public.audit_log_sanitize() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  k text;
  v jsonb;
  ok boolean;
begin
  new.actor_email := null;

  if new.action not in ('admin.bootstrap', 'admin.signed_in', 'settings.updated', 'seller.status_changed', 'audit.purged', 'help_ticket.deleted', 'help.staff_reply', 'help.admin_reply', 'help.admin_note', 'help.ticket_status', 'payment.exception_reviewed', 'google.rotation_failed', 'order.paid_cancelled', 'order.payment_transition', 'order.refund_state', 'order.replacement_created', 'seller_plan.activated', 'seller_plan.revoked') then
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
  elsif new.action in ('order.paid_cancelled', 'order.payment_transition', 'order.refund_state', 'order.replacement_created') then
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
end $$;
