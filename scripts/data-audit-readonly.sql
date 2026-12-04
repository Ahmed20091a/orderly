-- Item 6: SELECT-only audit plus one-split evidence checks.
-- Output columns: check_name | finding_count | samples (IDs/constraint names only).
-- Samples explicitly report "N of total"; no personal fields, code hashes, secrets,
-- provider transaction references, names, phone numbers, addresses, or payment amounts.
-- HUMAN RUNNER: always invoke psql with -X -v ON_ERROR_STOP=1 -At -F'|'. Without ON_ERROR_STOP, psql may report success after an SQL error.
-- Run with psql -X -v ON_ERROR_STOP=1 -At -F'|'. Any SQL error must fail the caller.

BEGIN READ ONLY;
DO $audit_guard$
BEGIN
  IF current_setting('transaction_read_only') <> 'on' THEN
    RAISE EXCEPTION 'data audit requires a read-only transaction';
  END IF;
END
$audit_guard$;

-- Negative control: this UPDATE must be rejected in the same read-only
-- transaction used by the audit. WHERE false prevents row changes if the
-- transaction guard is ever accidentally removed.
DO $audit_negative$
BEGIN
  BEGIN
    UPDATE public.orders SET total = total WHERE false;
    RAISE EXCEPTION 'read-only negative control failed: UPDATE was permitted';
  EXCEPTION
    WHEN read_only_sql_transaction THEN
      RAISE NOTICE 'READ ONLY NEGATIVE CONTROL PASS';
  END;
END
$audit_negative$;
WITH
seller_order_counts AS (
  SELECT s.id, s.store_name, s.store_slug, count(o.id)::bigint AS orders
  FROM public.sellers s LEFT JOIN public.orders o ON o.seller_id=s.id
  GROUP BY s.id,s.store_name,s.store_slug
),
test_sellers AS (
  SELECT id FROM seller_order_counts
  WHERE lower(coalesce(store_name,'') || ' ' || coalesce(store_slug,'')) ~
    '(test|demo|sample|fixture|seed|paytest|shopify|تجربة|اختبار|تشخيص|شوبيفاي|مدفوعات)'
     OR orders >= greatest(50, (SELECT count(*)*0.80 FROM public.orders))
),
test_seller_orders AS (
  SELECT o.id FROM public.orders o JOIN test_sellers s ON s.id=o.seller_id
),
orph_orders_seller AS (SELECT o.id FROM public.orders o WHERE NOT EXISTS (SELECT 1 FROM public.sellers s WHERE s.id=o.seller_id)),
orph_items AS (SELECT i.id FROM public.order_items i WHERE NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id=i.order_id)),
orph_pay_order AS (SELECT p.id FROM public.order_payments p WHERE NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id=p.order_id)),
orph_pay_seller AS (SELECT p.id FROM public.order_payments p WHERE p.seller_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.sellers s WHERE s.id=p.seller_id)),
orph_products AS (SELECT p.id FROM public.products p WHERE NOT EXISTS (SELECT 1 FROM public.sellers s WHERE s.id=p.seller_id)),
orph_leads AS (SELECT l.id FROM public.leads l WHERE NOT EXISTS (SELECT 1 FROM public.sellers s WHERE s.id=l.seller_id)),
orph_msgs AS (SELECT m.id FROM public.help_messages m WHERE NOT EXISTS (SELECT 1 FROM public.help_tickets t WHERE t.id=m.ticket_id)),
orph_ticket_seller AS (SELECT t.id FROM public.help_tickets t WHERE t.seller_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.sellers s WHERE s.id=t.seller_id)),
orph_pe_order AS (SELECT e.seller_id::text || ':' || e.platform || ':' || e.external_id AS id FROM public.platform_events e WHERE e.order_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.id=e.order_id)),
orph_pe_seller AS (SELECT e.seller_id::text || ':' || e.platform || ':' || e.external_id AS id FROM public.platform_events e WHERE NOT EXISTS (SELECT 1 FROM public.sellers s WHERE s.id=e.seller_id)),
orph_push AS (SELECT p.admin_user AS id FROM public.push_subscriptions p WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=p.admin_user)),
orph_sources AS (SELECT x.seller_id AS id FROM public.seller_sources x WHERE NOT EXISTS (SELECT 1 FROM public.sellers s WHERE s.id=x.seller_id)),
orph_configs AS (SELECT c.seller_id AS id FROM public.store_configs c WHERE NOT EXISTS (SELECT 1 FROM public.sellers s WHERE s.id=c.seller_id)),
orph_sellers_user AS (SELECT s.id FROM public.sellers s WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=s.id)),
orph_audit_actor AS (SELECT a.id FROM public.audit_log a WHERE a.actor_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id=a.actor_id)),
dup_users AS (SELECT min(id::text) AS id FROM auth.users WHERE email IS NOT NULL GROUP BY public.canonical_email(email) HAVING count(*)>1),
dup_sellers_email AS (SELECT min(id::text) AS id FROM public.sellers WHERE email IS NOT NULL GROUP BY public.canonical_email(email) HAVING count(*)>1),
dup_slug AS (SELECT min(id::text) AS id FROM public.sellers WHERE store_slug IS NOT NULL GROUP BY store_slug HAVING count(*)>1),
dup_public_id AS (SELECT min(id::text) AS id FROM public.orders GROUP BY public_id HAVING count(*)>1),
dup_product_name AS (SELECT min(id::text) AS id FROM public.products GROUP BY seller_id,lower(name) HAVING count(*)>1),
dup_claim AS (SELECT min(id::text) AS id FROM public.help_tickets GROUP BY claim_secret HAVING count(*)>1),
total_mismatch AS (
 SELECT o.id FROM public.orders o
 WHERE coalesce(o.total,0) IS DISTINCT FROM
   greatest(coalesce((SELECT sum(i.price*i.quantity) FROM public.order_items i WHERE i.order_id=o.id),0)
   +coalesce(o.shipping_fee,0)-coalesce(o.discount,0),0)
),
paid_no_payment AS (
 SELECT o.id FROM public.orders o WHERE o.payment_status='paid'
 AND NOT EXISTS(SELECT 1 FROM public.order_payments p WHERE p.order_id=o.id AND p.outcome='paid')
),
unpaid_with_payment AS (
 SELECT o.id FROM public.orders o WHERE o.payment_status='unpaid'
 AND EXISTS(SELECT 1 FROM public.order_payments p WHERE p.order_id=o.id AND p.outcome='paid')
),
payment_amount_mismatches AS (
 SELECT p.id FROM public.order_payments p JOIN public.orders o ON o.id=p.order_id
 WHERE p.amount_cents IS DISTINCT FROM round(o.total*100)::bigint
),
paid_payment_amount_mismatches AS (
 SELECT p.id FROM public.order_payments p JOIN public.orders o ON o.id=p.order_id
 WHERE p.outcome='paid' AND p.amount_cents IS DISTINCT FROM round(o.total*100)::bigint
),
negatives AS (SELECT id FROM public.orders WHERE coalesce(total,0)<0 OR coalesce(shipping_fee,0)<0 OR coalesce(discount,0)<0),
payment_problems_now AS (
 SELECT p.id FROM public.order_payments p
 WHERE p.outcome IN ('amount_mismatch','order_mismatch','duplicate_paid','order_closed')
 AND p.review_state IS NULL AND p.created_at>now()-interval '24 hours'
),
pending_sellers_7d AS (SELECT id FROM public.sellers WHERE status='pending' AND created_at<now()-interval '7 days'),
old_new_orders AS (SELECT id FROM public.orders WHERE status='new' AND payment_status='unpaid' AND created_at<now()-interval '30 days'),
expired_signup_codes AS (SELECT user_id AS id FROM public.signup_codes WHERE expires_at<now()),
expired_reset_codes AS (SELECT user_id AS id FROM public.password_reset_codes WHERE expires_at<now()),
old_rate_limits AS (SELECT 'identifier withheld'::text AS id FROM public.rate_limits WHERE window_started_at<now()-interval '2 days'),
old_admin_codes AS (SELECT user_id::text || ':' || session_id::text AS id FROM public.admin_email_codes WHERE expires_at<now()-interval '1 day'),
stale_tickets AS (SELECT id FROM public.help_tickets WHERE status='waiting_support' AND coalesce(last_message_at,created_at)<now()-interval '7 days'),
old_platform_events AS (SELECT external_id AS id FROM public.platform_events WHERE created_at<now()-interval '90 days'),
stale_sellers AS (SELECT id FROM public.sellers WHERE status='pending' AND created_at<now()-interval '7 days'),
sellers_without_store AS (
 SELECT s.id FROM public.sellers s
 WHERE NOT EXISTS (SELECT 1 FROM public.store_configs c WHERE c.seller_id=s.id)
),
sellers_without_public_slug AS (
 SELECT s.id FROM public.sellers s WHERE nullif(btrim(s.store_slug),'') IS NULL
),
required_nulls AS (
 SELECT 'sellers.email'::text AS field_name,s.id::text AS sample_id FROM public.sellers s WHERE s.email IS NULL
 UNION ALL SELECT 'sellers.store_name',s.id::text FROM public.sellers s WHERE s.store_name IS NULL
 UNION ALL SELECT 'orders.seller_id',o.id::text FROM public.orders o WHERE o.seller_id IS NULL
 UNION ALL SELECT 'orders.total',o.id::text FROM public.orders o WHERE o.total IS NULL
 UNION ALL SELECT 'order_items.order_id',i.id::text FROM public.order_items i WHERE i.order_id IS NULL
 UNION ALL SELECT 'order_items.quantity',i.id::text FROM public.order_items i WHERE i.quantity IS NULL
 UNION ALL SELECT 'order_items.price',i.id::text FROM public.order_items i WHERE i.price IS NULL
 UNION ALL SELECT 'order_payments.order_id',p.id::text FROM public.order_payments p WHERE p.order_id IS NULL
 UNION ALL SELECT 'order_payments.seller_id',p.id::text FROM public.order_payments p WHERE p.seller_id IS NULL
 UNION ALL SELECT 'order_payments.amount_cents',p.id::text FROM public.order_payments p WHERE p.amount_cents IS NULL
 UNION ALL SELECT 'order_payments.outcome',p.id::text FROM public.order_payments p WHERE p.outcome IS NULL
 UNION ALL SELECT 'orders.customer_name',o.id::text FROM public.orders o WHERE o.customer_name IS NULL
 UNION ALL SELECT 'orders.customer_phone',o.id::text FROM public.orders o WHERE o.customer_phone IS NULL
 UNION ALL SELECT 'orders.channel',o.id::text FROM public.orders o WHERE o.channel IS NULL
 UNION ALL SELECT 'orders.status',o.id::text FROM public.orders o WHERE o.status IS NULL
 UNION ALL SELECT 'orders.payment_status',o.id::text FROM public.orders o WHERE o.payment_status IS NULL
 UNION ALL SELECT 'orders.payment_method',o.id::text FROM public.orders o WHERE o.payment_method IS NULL
 UNION ALL SELECT 'orders.delivery_status',o.id::text FROM public.orders o WHERE o.delivery_status IS NULL
 UNION ALL SELECT 'order_items.name',i.id::text FROM public.order_items i WHERE i.name IS NULL
 UNION ALL SELECT 'order_payments.gateway',p.id::text FROM public.order_payments p WHERE p.gateway IS NULL
 UNION ALL SELECT 'order_payments.provider_txn',p.id::text FROM public.order_payments p WHERE p.provider_txn IS NULL
),
fk_metadata AS (
 SELECT format('%I.%I:%I',ns.nspname,t.relname,c.conname) AS label
 FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid
 JOIN pg_namespace ns ON ns.oid=t.relnamespace
 WHERE c.contype='f' AND ns.nspname IN ('public','auth')
 AND (NOT c.convalidated OR EXISTS(SELECT 1 FROM pg_trigger tr WHERE tr.tgconstraint=c.oid AND tr.tgisinternal AND tr.tgenabled='D'))
),
finding_rows AS (
 SELECT 'orphan: orders->sellers'::text AS check_name,id::text AS sample_id FROM orph_orders_seller
 UNION ALL SELECT 'orphan: order_items->orders',id::text FROM orph_items
 UNION ALL SELECT 'orphan: order_payments->orders',id::text FROM orph_pay_order
 UNION ALL SELECT 'orphan: order_payments->sellers',id::text FROM orph_pay_seller
 UNION ALL SELECT 'orphan: products->sellers',id::text FROM orph_products
 UNION ALL SELECT 'orphan: leads->sellers',id::text FROM orph_leads
 UNION ALL SELECT 'orphan: help_messages->tickets',id::text FROM orph_msgs
 UNION ALL SELECT 'orphan: help_tickets->sellers',id::text FROM orph_ticket_seller
 UNION ALL SELECT 'orphan: platform_events->orders',id::text FROM orph_pe_order
 UNION ALL SELECT 'orphan: platform_events->sellers',id::text FROM orph_pe_seller
 UNION ALL SELECT 'orphan: push_subscriptions->users',id::text FROM orph_push
 UNION ALL SELECT 'orphan: seller_sources->sellers',id::text FROM orph_sources
 UNION ALL SELECT 'orphan: store_configs->sellers',id::text FROM orph_configs
 UNION ALL SELECT 'orphan: sellers->auth.users',id::text FROM orph_sellers_user
 UNION ALL SELECT 'orphan: audit_log.actor->auth.users',id::text FROM orph_audit_actor
 UNION ALL SELECT 'duplicate: auth.users email',id FROM dup_users
 UNION ALL SELECT 'duplicate: sellers email',id FROM dup_sellers_email
 UNION ALL SELECT 'duplicate: sellers store_slug',id FROM dup_slug
 UNION ALL SELECT 'duplicate: orders public_id',id FROM dup_public_id
 UNION ALL SELECT 'duplicate: products name per seller',id FROM dup_product_name
 UNION ALL SELECT 'duplicate: help_tickets claim_secret',id FROM dup_claim
 UNION ALL SELECT 'money: order total differs from items+shipping-discount',id::text FROM total_mismatch
 UNION ALL SELECT 'money: paid order without paid payment',id::text FROM paid_no_payment
 UNION ALL SELECT 'money: unpaid order with paid payment',id::text FROM unpaid_with_payment
 UNION ALL SELECT 'money: payment amount differs from order total (all outcomes)',id::text FROM payment_amount_mismatches
 UNION ALL SELECT 'money: paid payment amount differs from order total',id::text FROM paid_payment_amount_mismatches
 UNION ALL SELECT 'money: negative order total/shipping/discount',id::text FROM negatives
 UNION ALL SELECT 'money: unresolved payment exception in last 24h',id::text FROM payment_problems_now
 UNION ALL SELECT 'stale: pending sellers > 7 days',id::text FROM pending_sellers_7d
 UNION ALL SELECT 'stale: unpaid new orders > 30 days',id::text FROM old_new_orders
 UNION ALL SELECT 'stale: expired signup_codes',id::text FROM expired_signup_codes
 UNION ALL SELECT 'stale: expired password_reset_codes',id::text FROM expired_reset_codes
 UNION ALL SELECT 'stale: rate_limits > 2 days',id::text FROM old_rate_limits
 UNION ALL SELECT 'stale: unverified admin_email_codes expired > 1 day',id FROM old_admin_codes
 UNION ALL SELECT 'stale: waiting_support tickets > 7 days',id::text FROM stale_tickets
 UNION ALL SELECT 'stale: platform_events > 90 days',id::text FROM old_platform_events
 UNION ALL SELECT 'test-data: sellers matching multilingual/test markers or dominant order volume',id::text FROM test_sellers
 UNION ALL SELECT 'test-data: orders owned by candidate test sellers',id::text FROM test_seller_orders
 UNION ALL SELECT 'seller: missing store config (informational)',id::text FROM sellers_without_store
 UNION ALL SELECT 'seller: missing public store slug (informational)',id::text FROM sellers_without_public_slug
 UNION ALL SELECT 'required NULL: ' || field_name,sample_id FROM required_nulls
 UNION ALL SELECT 'foreign-key metadata: unvalidated or disabled',label FROM fk_metadata
),
findings AS (
 SELECT check_name,count(*)::bigint AS finding_count,
        string_agg(sample_id, ', ' ORDER BY sample_id::text COLLATE "C") FILTER (WHERE sample_rank<=5) AS samples
 FROM (
   SELECT check_name,sample_id,row_number() OVER(PARTITION BY check_name ORDER BY sample_id::text COLLATE "C") AS sample_rank
   FROM finding_rows
 ) q GROUP BY check_name
),
check_catalog(check_name) AS (
 VALUES
 ('orphan: orders->sellers'),
 ('orphan: order_items->orders'),
 ('orphan: order_payments->orders'),
 ('orphan: order_payments->sellers'),
 ('orphan: products->sellers'),
 ('orphan: leads->sellers'),
 ('orphan: help_messages->tickets'),
 ('orphan: help_tickets->sellers'),
 ('orphan: platform_events->orders'),
 ('orphan: platform_events->sellers'),
 ('orphan: push_subscriptions->users'),
 ('orphan: seller_sources->sellers'),
 ('orphan: store_configs->sellers'),
 ('orphan: sellers->auth.users'),
 ('orphan: audit_log.actor->auth.users'),
 ('duplicate: auth.users email'),
 ('duplicate: sellers email'),
 ('duplicate: sellers store_slug'),
 ('duplicate: orders public_id'),
 ('duplicate: products name per seller'),
 ('duplicate: help_tickets claim_secret'),
 ('money: order total differs from items+shipping-discount'),
 ('money: paid order without paid payment'),
 ('money: unpaid order with paid payment'),
 ('money: payment amount differs from order total (all outcomes)'),
 ('money: paid payment amount differs from order total'),
 ('money: negative order total/shipping/discount'),
 ('money: unresolved payment exception in last 24h'),
 ('stale: pending sellers > 7 days'),
 ('stale: unpaid new orders > 30 days'),
 ('stale: expired signup_codes'),
 ('stale: expired password_reset_codes'),
 ('stale: rate_limits > 2 days'),
 ('stale: unverified admin_email_codes expired > 1 day'),
 ('stale: waiting_support tickets > 7 days'),
 ('stale: platform_events > 90 days'),
 ('test-data: sellers matching multilingual/test markers or dominant order volume'),
 ('test-data: orders owned by candidate test sellers'),
 ('seller: missing store config (informational)'),
 ('seller: missing public store slug (informational)'),
 ('foreign-key metadata: unvalidated or disabled'),
 ('required NULL: sellers.email'),
 ('required NULL: sellers.store_name'),
 ('required NULL: orders.seller_id'),
 ('required NULL: orders.total'),
 ('required NULL: order_items.order_id'),
 ('required NULL: order_items.quantity'),
 ('required NULL: order_items.price'),
 ('required NULL: order_payments.order_id'),
 ('required NULL: order_payments.seller_id'),
 ('required NULL: order_payments.amount_cents'),
 ('required NULL: order_payments.outcome'),
 ('required NULL: orders.customer_name'),
 ('required NULL: orders.customer_phone'),
 ('required NULL: orders.channel'),
 ('required NULL: orders.status'),
 ('required NULL: orders.payment_status'),
 ('required NULL: orders.payment_method'),
 ('required NULL: orders.delivery_status'),
 ('required NULL: order_items.name'),
 ('required NULL: order_payments.gateway'),
 ('required NULL: order_payments.provider_txn')
),
seller_dependency_rows AS (
 SELECT s.id AS seller_id, 'public.orders'::text AS child_table, count(o.id)::bigint AS row_count
 FROM public.sellers s LEFT JOIN public.orders o ON o.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.products', count(p.id)::bigint
 FROM public.sellers s LEFT JOIN public.products p ON p.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.leads', count(l.id)::bigint
 FROM public.sellers s LEFT JOIN public.leads l ON l.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.order_payments', count(p.id)::bigint
 FROM public.sellers s LEFT JOIN public.order_payments p ON p.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.help_tickets', count(t.id)::bigint
 FROM public.sellers s LEFT JOIN public.help_tickets t ON t.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.platform_events', count(e.external_id)::bigint
 FROM public.sellers s LEFT JOIN public.platform_events e ON e.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.store_configs', count(c.seller_id)::bigint
 FROM public.sellers s LEFT JOIN public.store_configs c ON c.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.seller_sources', count(x.seller_id)::bigint
 FROM public.sellers s LEFT JOIN public.seller_sources x ON x.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.coupon_uses', count(cu.seller_id)::bigint
 FROM public.sellers s LEFT JOIN public.coupon_uses cu ON cu.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.payment_exception_notifications', count(pen.seller_id)::bigint
 FROM public.sellers s LEFT JOIN public.payment_exception_notifications pen ON pen.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.platform_connections', count(pc.seller_id)::bigint
 FROM public.sellers s LEFT JOIN public.platform_connections pc ON pc.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.platform_pull', count(pp.seller_id)::bigint
 FROM public.sellers s LEFT JOIN public.platform_pull pp ON pp.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.platform_requests', count(pr.seller_id)::bigint
 FROM public.sellers s LEFT JOIN public.platform_requests pr ON pr.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.seller_gateways', count(sg.seller_id)::bigint
 FROM public.sellers s LEFT JOIN public.seller_gateways sg ON sg.seller_id=s.id GROUP BY s.id
 UNION ALL SELECT s.id, 'public.seller_plans', count(sp.seller_id)::bigint
 FROM public.sellers s LEFT JOIN public.seller_plans sp ON sp.seller_id=s.id GROUP BY s.id
),
seller_fk_catalog AS (
 SELECT format('%I.%I.%I -> %I.%I.%I [validated=%s]',
   child_ns.nspname, child_rel.relname, child_att.attname,
   parent_ns.nspname, parent_rel.relname, parent_att.attname, c.convalidated) AS fk_description
 FROM pg_constraint c
 JOIN pg_class child_rel ON child_rel.oid=c.conrelid
 JOIN pg_namespace child_ns ON child_ns.oid=child_rel.relnamespace
 JOIN pg_class parent_rel ON parent_rel.oid=c.confrelid
 JOIN pg_namespace parent_ns ON parent_ns.oid=parent_rel.relnamespace
 CROSS JOIN LATERAL unnest(c.conkey,c.confkey) AS key_pair(child_attnum,parent_attnum)
 JOIN pg_attribute child_att ON child_att.attrelid=child_rel.oid AND child_att.attnum=key_pair.child_attnum
 JOIN pg_attribute parent_att ON parent_att.attrelid=parent_rel.oid AND parent_att.attnum=key_pair.parent_attnum
 WHERE c.contype='f' AND c.confrelid='public.sellers'::regclass AND parent_att.attname='id'
),
seller_dependency_ranked AS (
 SELECT seller_id, child_table, row_count,
        row_number() OVER (PARTITION BY child_table ORDER BY seller_id::text COLLATE "C") AS sample_rank
 FROM seller_dependency_rows
),
seller_fk_ranked AS (
 SELECT fk_description,
        row_number() OVER (ORDER BY fk_description COLLATE "C") AS sample_rank
 FROM seller_fk_catalog
),
table_totals AS (
 SELECT 'table total: orders'::text AS check_name,count(*)::bigint AS finding_count FROM public.orders
 UNION ALL SELECT 'table total: sellers',count(*) FROM public.sellers
 UNION ALL SELECT 'table total: products',count(*) FROM public.products
 UNION ALL SELECT 'table total: order_items',count(*) FROM public.order_items
 UNION ALL SELECT 'table total: order_payments',count(*) FROM public.order_payments
 UNION ALL SELECT 'table total: leads',count(*) FROM public.leads
 UNION ALL SELECT 'table total: customers',count(*) FROM public.customers
 UNION ALL SELECT 'table total: audit execution role (' || current_user || ')',1::bigint
 UNION ALL SELECT 'table total: seller dependencies: direct FK tables',count(*)::bigint FROM seller_dependency_rows
 UNION ALL SELECT 'table total: seller FK catalog: constraints referencing sellers.id',count(*)::bigint FROM seller_fk_catalog
)
SELECT c.check_name,coalesce(f.finding_count,0)::bigint AS finding_count,
 CASE WHEN coalesce(f.finding_count,0)=0 THEN '0 of 0'
      ELSE least(f.finding_count,5)::text || ' of ' || f.finding_count::text || ': ' || coalesce(f.samples,'') END AS samples
FROM check_catalog c
LEFT JOIN findings f USING(check_name)
UNION ALL
SELECT check_name,finding_count,'total rows' FROM table_totals
UNION ALL
SELECT 'seller dependency detail: ' || child_table, count(*)::bigint,
       least(count(*),5)::text || ' of ' || count(*)::text || ': ' ||
       string_agg(seller_id::text || '=' || row_count::text, ', ' ORDER BY seller_id::text COLLATE "C")
         FILTER (WHERE sample_rank <= 5)
FROM seller_dependency_ranked GROUP BY child_table
UNION ALL
SELECT 'seller FK catalog detail', count(*)::bigint,
       least(count(*),5)::text || ' of ' || count(*)::text || ': ' ||
       string_agg(fk_description, '; ' ORDER BY fk_description COLLATE "C")
         FILTER (WHERE sample_rank <= 5)
FROM seller_fk_ranked
ORDER BY check_name;

ROLLBACK;
