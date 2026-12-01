-- Round 7. Compatible with the deployed build (e1ceb9c): no signature changes.

-- 1. Client-reachable SECURITY DEFINER functions are an explicit allowlist. Every other definer function in
--    public (record_gateway_payment, get_gateway_for_webhook, claim/finish_google_rotation, revoke_user_sessions,
--    daily_digest, purge_*, list_due_platform_pulls, ...) is service_role only. Idempotent, and it also
--    catches any definer function added later by a migration that forgot its own revoke.
do $$
declare
  r record;
  client_fns constant text[] := array[
    'admin_payment_exceptions','admin_save_push_subscription','admin_set_seller_status','admin_drop_push_subscription',
    'admin_list_sellers','admin_stats','admin_audit_log','admin_get_settings','admin_access','admin_update_settings',
    'list_platform_pull','customer_orders','set_store','admin_email_verified','remove_platform_connection',
    'list_platform_connections','admin_issue_email_code','help_admin_note','request_platform','save_source_step',
    'admin_verify_email_code','seller_is_active','seller_is_suspended','help_admin_mark_read','help_admin_set_status',
    'help_admin_delete','help_list_tickets','admin_review_payment_exception','admin_totp_required','assert_admin_aal2',
    'review_order','help_admin_reply','free_plan_limit','create_order','update_order_details'];
begin
  for r in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosecdef
  loop
    if r.proname = any (client_fns) then
      execute format('revoke execute on function %s from public, anon', r.sig);
      execute format('grant execute on function %s to authenticated', r.sig);
    else
      execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
    end if;
  end loop;
end $$;

-- 2. A paid or refunded order cannot be rejected. Permanent owner decision 2026-12-01 (confirmed via the main agent) (docs/paid-order-lock.md):
--    post-payment handling is a separate merchant-decided refund/cancel step, planned and not yet built.
create or replace function public.review_order(p_order_id uuid, p_decision text)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  o public.orders%rowtype;
  used integer;
begin
  if public.seller_is_suspended() then raise exception 'seller_suspended'; end if;
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_decision is null or p_decision not in ('accept', 'reject') then raise exception 'invalid_decision'; end if;
  select * into o from public.orders where id = p_order_id and seller_id = auth.uid() for update;
  if not found or o.review_status <> 'pending' then raise exception 'order_not_found'; end if;
  if p_decision = 'reject' and o.payment_status in ('paid', 'refunded') then
    raise exception 'paid_order_cannot_reject: a paid order cannot be rejected, refund it with the payment provider first';
  end if;

  perform set_config('orderly.review', 'on', true);
  if p_decision = 'accept' then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(o.seller_id::text));
    select count(*) into used from public.orders
     where seller_id = o.seller_id and id <> o.id and review_status = 'accepted'
       and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
       and status not in ('cancelled', 'returned');
    if used >= public.free_plan_limit() then
      perform set_config('orderly.review', 'off', true);
      raise exception 'free_plan_limit_reached';
    end if;
    update public.orders set review_status = 'accepted', status = 'confirmed', updated_at = now() where id = o.id;
  else
    update public.orders set review_status = 'rejected', status = 'cancelled', updated_at = now() where id = o.id;
  end if;
  perform set_config('orderly.review', 'off', true);
  return o.id;
end;
$function$;

-- 3. 'refunded' is as final as 'paid' for the checkout entry points.
create or replace function public.prepare_gateway_checkout(p_public_id text, p_gateway text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  o public.orders%rowtype;
  g public.seller_gateways%rowtype;
  c text;
begin
  if p_public_id is null or p_public_id !~ '^[0-9a-f]{48}$' then raise exception 'invalid_order'; end if;
  select * into o from public.orders where public_id = p_public_id and source = 'storefront';
  if not found then raise exception 'invalid_order'; end if;
  if o.payment_status not in ('paid', 'refunded') and o.status in ('cancelled', 'returned') then raise exception 'invalid_order'; end if;
  if o.payment_status in ('paid', 'refunded') then raise exception 'already_paid'; end if;
  if o.created_at < now() - interval '2 hours' then raise exception 'invalid_order'; end if;
  select currency into c from public.sellers where id = o.seller_id;
  if c is distinct from 'EGP' then raise exception 'unsupported_currency'; end if;
  select * into g from public.seller_gateways where seller_id = o.seller_id and gateway = p_gateway and enabled;
  if not found then raise exception 'gateway_unavailable'; end if;
  if o.total < 1 then raise exception 'invalid_order'; end if;
  update public.orders set payment_method = 'other' where id = o.id and payment_method <> 'other';
  return jsonb_build_object('seller_id', o.seller_id, 'amount_cents', round(o.total * 100)::bigint,
                            'mode', g.mode, 'fields', g.fields, 'sealed', g.sealed,
                            'customer_name', o.customer_name, 'customer_phone', o.customer_phone,
                            'currency', c);
end;
$function$;

create or replace function public.record_gateway_intention(p_public_id text, p_paymob_order text)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare n integer;
begin
  if coalesce(p_public_id, '') !~ '^[0-9a-f]{48}$' or coalesce(p_paymob_order, '') = '' or char_length(p_paymob_order) > 40 then
    return false;
  end if;
  update public.orders set paymob_order_id = left(p_paymob_order, 40)
   where public_id = p_public_id and source = 'storefront' and payment_status not in ('paid', 'refunded');
  get diagnostics n = row_count;
  return n = 1;
end $function$;
