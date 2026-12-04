-- Item 6 (فحص البيانات وتنظيفها): read-only audit of production data.
-- Every statement is a SELECT. Output is one row per check: name | count | detail.
\pset pager off
with
orph_orders_seller as (select count(*) n from public.orders o where not exists (select 1 from public.sellers s where s.id = o.seller_id)),
orph_items as (select count(*) n from public.order_items i where not exists (select 1 from public.orders o where o.id = i.order_id)),
orph_pay_order as (select count(*) n from public.order_payments p where not exists (select 1 from public.orders o where o.id = p.order_id)),
orph_pay_seller as (select count(*) n from public.order_payments p where p.seller_id is not null and not exists (select 1 from public.sellers s where s.id = p.seller_id)),
orph_products as (select count(*) n from public.products p where not exists (select 1 from public.sellers s where s.id = p.seller_id)),
orph_leads as (select count(*) n from public.leads l where not exists (select 1 from public.sellers s where s.id = l.seller_id)),
orph_msgs as (select count(*) n from public.help_messages m where not exists (select 1 from public.help_tickets t where t.id = m.ticket_id)),
orph_ticket_seller as (select count(*) n from public.help_tickets t where t.seller_id is not null and not exists (select 1 from public.sellers s where s.id = t.seller_id)),
orph_pe_order as (select count(*) n from public.platform_events e where e.order_id is not null and not exists (select 1 from public.orders o where o.id = e.order_id)),
orph_pe_seller as (select count(*) n from public.platform_events e where not exists (select 1 from public.sellers s where s.id = e.seller_id)),
orph_push as (select count(*) n from public.push_subscriptions p where not exists (select 1 from auth.users u where u.id = p.admin_user)),
orph_sources as (select count(*) n from public.seller_sources s where not exists (select 1 from public.sellers x where x.id = s.seller_id)),
orph_configs as (select count(*) n from public.store_configs c where not exists (select 1 from public.sellers s where s.id = c.seller_id)),
orph_sellers_user as (select count(*) n from public.sellers s where not exists (select 1 from auth.users u where u.id = s.id)),
orph_audit_actor as (select count(*) n from public.audit_log a where a.actor_id is not null and not exists (select 1 from auth.users u where u.id = a.actor_id)),
dup_users as (select count(*) n from (select lower(email) from auth.users group by 1 having count(*) > 1) d),
dup_sellers_email as (select count(*) n from (select lower(email) from public.sellers group by 1 having count(*) > 1) d),
dup_slug as (select count(*) n from (select store_slug from public.sellers where store_slug is not null group by 1 having count(*) > 1) d),
dup_public_id as (select count(*) n from (select public_id from public.orders group by 1 having count(*) > 1) d),
dup_product_name as (select count(*) n from (select seller_id, lower(name) from public.products group by 1,2 having count(*) > 1) d),
dup_claim as (select count(*) n from (select claim_secret from public.help_tickets group by 1 having count(*) > 1) d),
total_mismatch as (select count(*) n from public.orders o where coalesce(o.total,0) <> coalesce((select sum(i.price * i.quantity) from public.order_items i where i.order_id = o.id), 0) + coalesce(o.shipping_fee,0) - coalesce(o.discount,0)),
paid_no_payment as (select count(*) n from public.orders o where o.payment_status = 'paid' and not exists (select 1 from public.order_payments p where p.order_id = o.id and p.outcome = 'paid')),
unpaid_with_payment as (select count(*) n from public.orders o where o.payment_status = 'unpaid' and exists (select 1 from public.order_payments p where p.order_id = o.id and p.outcome = 'paid')),
negatives as (select count(*) n from public.orders where coalesce(total,0) < 0 or coalesce(shipping_fee,0) < 0 or coalesce(discount,0) < 0),
payment_problems_now as (select count(*) n from public.order_payments p where p.outcome in ('amount_mismatch','order_mismatch','duplicate_paid') and p.review_state is null and p.created_at > now() - interval '24 hours'),
pending_sellers_7d as (select count(*) n from public.sellers where status = 'pending' and created_at < now() - interval '7 days'),
old_new_orders as (select count(*) n from public.orders where status = 'new' and payment_status = 'unpaid' and created_at < now() - interval '30 days'),
expired_signup_codes as (select count(*) n from public.signup_codes where expires_at < now()),
expired_reset_codes as (select count(*) n from public.password_reset_codes where expires_at < now()),
old_rate_limits as (select count(*) n from public.rate_limits where window_started_at < now() - interval '2 days'),
old_admin_codes as (select count(*) n from public.admin_email_codes where expires_at < now() - interval '1 day'),
stale_tickets as (select count(*) n from public.help_tickets where status = 'waiting_support' and coalesce(last_message_at, created_at) < now() - interval '7 days'),
old_platform_events as (select count(*) n from public.platform_events where created_at < now() - interval '90 days')
select 'orphans: orders->sellers', n from orph_orders_seller
union all select 'orphans: order_items->orders', n from orph_items
union all select 'orphans: order_payments->orders', n from orph_pay_order
union all select 'orphans: order_payments->sellers', n from orph_pay_seller
union all select 'orphans: products->sellers', n from orph_products
union all select 'orphans: leads->sellers', n from orph_leads
union all select 'orphans: help_messages->tickets', n from orph_msgs
union all select 'orphans: help_tickets->sellers', n from orph_ticket_seller
union all select 'orphans: platform_events->orders', n from orph_pe_order
union all select 'orphans: platform_events->sellers', n from orph_pe_seller
union all select 'orphans: push_subscriptions->users', n from orph_push
union all select 'orphans: seller_sources->sellers', n from orph_sources
union all select 'orphans: store_configs->sellers', n from orph_configs
union all select 'orphans: sellers->auth.users', n from orph_sellers_user
union all select 'orphans: audit_log.actor->auth.users', n from orph_audit_actor
union all select 'duplicates: auth.users email', n from dup_users
union all select 'duplicates: sellers email', n from dup_sellers_email
union all select 'duplicates: sellers store_slug', n from dup_slug
union all select 'duplicates: orders public_id', n from dup_public_id
union all select 'duplicates: products name per seller', n from dup_product_name
union all select 'duplicates: help_tickets claim_secret', n from dup_claim
union all select 'money: order total != sum(items)', n from total_mismatch
union all select 'money: paid order with no paid payment row', n from paid_no_payment
union all select 'money: unpaid order with a paid payment row', n from unpaid_with_payment
union all select 'money: negative total/shipping/discount', n from negatives
union all select 'money: payment problems in last 24h', n from payment_problems_now
union all select 'stale: sellers pending > 7 days', n from pending_sellers_7d
union all select 'stale: unpaid new orders > 30 days', n from old_new_orders
union all select 'stale: expired signup_codes', n from expired_signup_codes
union all select 'stale: expired password_reset_codes', n from expired_reset_codes
union all select 'stale: rate_limits > 2 days', n from old_rate_limits
union all select 'stale: admin_email_codes expired > 1 day', n from old_admin_codes
union all select 'stale: waiting_support tickets > 7 days', n from stale_tickets
union all select 'stale: platform_events > 90 days', n from old_platform_events;
