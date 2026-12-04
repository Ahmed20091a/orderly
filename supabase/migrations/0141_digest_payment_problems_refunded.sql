-- 0141: a refunded review row is resolved, so it is not a payment problem either.
-- 0140 stopped counting rows with review_state 'kept'; 'refunded' means the money was given
-- back and the row is closed, so it must not sit in the owner's daily count for a day either.
-- The exclusion is written as "not one of the resolved states" so a future review state still
-- counts by default instead of disappearing silently.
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
                            and review_state is distinct from 'kept'
                            and review_state is distinct from 'refunded'),
    'total_sellers', (select count(*) from public.sellers),
    'total_orders', (select count(*) from public.orders),
    'mail_counted', coalesce((select sum(request_count) from public.rate_limits
                               where scope in ('signup-code-day','reset-code-day','visit-day')
                                 and window_started_at >= now() - interval '24 hours'), 0)
  );
end;
$$;

insert into public.schema_migrations (version, name) values
  ('0141', 'digest_payment_problems_refunded')
on conflict (version) do nothing;
