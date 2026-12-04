-- Row counts and content checksums of the core tables (row text ordered by id). Same SQL runs on production and on a restored copy.
select 'orders', count(*), md5(coalesce(string_agg(t::text, '|' order by t.id), '')) from public.orders t;
select 'sellers', count(*), md5(coalesce(string_agg(t::text, '|' order by t.id), '')) from public.sellers t;
select 'products', count(*), md5(coalesce(string_agg(t::text, '|' order by t.id), '')) from public.products t;
select 'order_items', count(*), md5(coalesce(string_agg(t::text, '|' order by t.id), '')) from public.order_items t;
select 'order_payments', count(*), md5(coalesce(string_agg(t::text, '|' order by t.id), '')) from public.order_payments t;
select 'order_payments_amount_sum', coalesce(sum(amount_cents), 0) from public.order_payments;
select 'orders_total_sum', coalesce(sum(total), 0) from public.orders;
select 'auth_users', count(*) from auth.users;
select 'auth_mfa_factors', count(*) from auth.mfa_factors;
