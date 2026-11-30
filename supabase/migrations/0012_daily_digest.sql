-- Daily numbers for the owner summary. Callable by the service role only.
create or replace function public.daily_digest()
returns jsonb
language sql security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'new_sellers', (select count(*) from public.sellers where created_at >= now() - interval '24 hours'),
    'new_customers', (select count(*) from public.customers where created_at >= now() - interval '24 hours'),
    'orders', (select count(*) from public.orders where created_at >= now() - interval '24 hours'),
    'orders_value', coalesce((select sum(total) from public.orders where created_at >= now() - interval '24 hours' and status not in ('cancelled','returned')), 0),
    'payments_paid', (select count(*) from public.order_payments where created_at >= now() - interval '24 hours' and outcome = 'paid'),
    'payment_problems', (select count(*) from public.order_payments where created_at >= now() - interval '24 hours' and outcome in ('failed','amount_mismatch')),
    'total_sellers', (select count(*) from public.sellers),
    'total_orders', (select count(*) from public.orders)
  );
$$;
revoke all on function public.daily_digest() from public, anon, authenticated;
grant execute on function public.daily_digest() to service_role;
