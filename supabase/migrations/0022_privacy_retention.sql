-- 0022: privacy follow-ups from review round 3. Additive.
-- Rollback: recreate anonymize_customer from 0019 and daily_digest from 0012.

-- Customer anonymization also removes the phone number kept for coupon limits on that customer's orders.
create or replace function public.anonymize_customer(p_user uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  if p_user is null then raise exception 'invalid_request'; end if;
  perform set_config('orderly.anonymize', 'on', true);
  update public.coupon_uses set phone_key = 'removed-' || gen_random_uuid()::text
   where order_id in (select id from public.orders where customer_user_id = p_user);
  update public.orders
     set customer_name = 'عميل محذوف', customer_phone = '00000000', customer_address = null, notes = null, customer_user_id = null
   where customer_user_id = p_user;
  get diagnostics n = row_count;
  delete from public.customers where id = p_user;
  perform set_config('orderly.anonymize', 'off', true);
  return n;
end;
$$;
revoke all on function public.anonymize_customer(uuid) from public, anon, authenticated;
grant execute on function public.anonymize_customer(uuid) to service_role;

-- Stored visitor leads (name, phone) are kept 90 days, then removed by the daily job.
create or replace function public.daily_digest()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.leads where created_at < now() - interval '90 days';
  return jsonb_build_object(
    'new_sellers', (select count(*) from public.sellers where created_at >= now() - interval '24 hours'),
    'new_customers', (select count(*) from public.customers where created_at >= now() - interval '24 hours'),
    'orders', (select count(*) from public.orders where created_at >= now() - interval '24 hours'),
    'orders_value', coalesce((select sum(total) from public.orders where created_at >= now() - interval '24 hours' and status not in ('cancelled','returned')), 0),
    'payments_paid', (select count(*) from public.order_payments where created_at >= now() - interval '24 hours' and outcome = 'paid'),
    'payment_problems', (select count(*) from public.order_payments where created_at >= now() - interval '24 hours' and outcome in ('failed','amount_mismatch')),
    'total_sellers', (select count(*) from public.sellers),
    'total_orders', (select count(*) from public.orders)
  );
end;
$$;
revoke all on function public.daily_digest() from public, anon, authenticated;
grant execute on function public.daily_digest() to service_role;
