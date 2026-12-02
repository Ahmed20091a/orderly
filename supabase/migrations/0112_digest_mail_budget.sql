-- 0112: the daily digest also reports how many emails the app counted today for the three busiest
-- senders (signup codes, reset codes, new-visitor notice), so the owner sees the Brevo free-plan
-- daily cap (300) coming before signups start failing. Extra key only: old code ignores it.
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
    'total_orders', (select count(*) from public.orders),
    'mail_counted', coalesce((select sum(request_count) from public.rate_limits
                               where scope in ('signup-code-day','reset-code-day','visit-day')
                                 and window_started_at >= now() - interval '24 hours'), 0)
  );
end;
$$;
