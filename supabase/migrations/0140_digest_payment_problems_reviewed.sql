-- 0140: the daily digest stops reporting payments we already reviewed and deliberately kept.
-- payment_problems counted every failed or amount_mismatch row from the last 24 hours, including
-- rows whose review_state is 'kept' (reviewed, money explained, no action left). A settled test
-- row therefore showed up in the owner's daily mail as an open payment issue for a full day.
-- The count now skips 'kept' rows and keeps everything else exactly as it was: open and
-- refund_requested review rows, reviewed-refunded rows, and failed attempts with no review row.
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
    'payment_problems', (select count(*) from public.order_payments
                          where created_at >= now() - interval '24 hours'
                            and outcome in ('failed','amount_mismatch')
                            and review_state is distinct from 'kept'),
    'total_sellers', (select count(*) from public.sellers),
    'total_orders', (select count(*) from public.orders),
    'mail_counted', coalesce((select sum(request_count) from public.rate_limits
                               where scope in ('signup-code-day','reset-code-day','visit-day')
                                 and window_started_at >= now() - interval '24 hours'), 0)
  );
end;
$$;

insert into public.schema_migrations (version, name) values
  ('0140', 'digest_payment_problems_reviewed')
on conflict (version) do nothing;
