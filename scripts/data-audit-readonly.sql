-- Item 6: read-only data audit.
-- Run with a SELECT-only database role against a consistent snapshot.
-- This file contains SELECT statements only: no temp tables, DML, DDL, DO blocks,
-- explicit LOCK, advisory locks, or row-locking clauses.
-- Sample output contains row IDs only; no email, phone, address, names, or payment refs.

WITH
duplicate_seller_emails AS (
  SELECT s.id
  FROM public.sellers AS s
  WHERE nullif(btrim(s.email), '') IS NOT NULL
    AND public.canonical_email(s.email) IN (
      SELECT public.canonical_email(email)
      FROM public.sellers
      WHERE nullif(btrim(email), '') IS NOT NULL
      GROUP BY public.canonical_email(email)
      HAVING count(*) > 1
    )
),
duplicate_auth_emails AS (
  SELECT u.id
  FROM auth.users AS u
  WHERE nullif(btrim(u.email), '') IS NOT NULL
    AND public.canonical_email(u.email) IN (
      SELECT public.canonical_email(email)
      FROM auth.users
      WHERE nullif(btrim(email), '') IS NOT NULL
      GROUP BY public.canonical_email(email)
      HAVING count(*) > 1
    )
),
order_total_mismatches AS (
  SELECT o.id
  FROM public.orders AS o
  LEFT JOIN (
    SELECT order_id, sum(quantity::numeric * price) AS items_total
    FROM public.order_items
    GROUP BY order_id
  ) AS i ON i.order_id = o.id
  WHERE o.total IS DISTINCT FROM
    greatest(coalesce(i.items_total, 0) + o.shipping_fee - o.discount, 0)
),
payment_amount_differences_all_outcomes AS (
  SELECT p.id
  FROM public.order_payments AS p
  JOIN public.orders AS o ON o.id = p.order_id
  WHERE p.amount_cents IS DISTINCT FROM round(o.total * 100)::bigint
),
paid_payment_amount_mismatches AS (
  SELECT p.id
  FROM public.order_payments AS p
  JOIN public.orders AS o ON o.id = p.order_id
  WHERE p.outcome = 'paid'
    AND p.amount_cents IS DISTINCT FROM round(o.total * 100)::bigint
),
orphan_order_items AS (
  SELECT i.id
  FROM public.order_items AS i
  LEFT JOIN public.orders AS o ON o.id = i.order_id
  WHERE o.id IS NULL
),
orphan_order_payments AS (
  SELECT p.id
  FROM public.order_payments AS p
  LEFT JOIN public.orders AS o ON o.id = p.order_id
  WHERE o.id IS NULL
),
orders_without_seller AS (
  SELECT o.id
  FROM public.orders AS o
  LEFT JOIN public.sellers AS s ON s.id = o.seller_id
  WHERE s.id IS NULL
),
sellers_without_store_config AS (
  SELECT s.id
  FROM public.sellers AS s
  LEFT JOIN public.store_configs AS c ON c.seller_id = s.id
  WHERE c.seller_id IS NULL
),
sellers_without_public_store_slug AS (
  SELECT s.id
  FROM public.sellers AS s
  WHERE nullif(btrim(s.store_slug), '') IS NULL
),
required_nulls AS (
  SELECT 'sellers.email'::text AS field_name, s.id
  FROM public.sellers AS s WHERE s.email IS NULL
  UNION ALL
  SELECT 'sellers.store_name', s.id
  FROM public.sellers AS s WHERE s.store_name IS NULL
  UNION ALL
  SELECT 'orders.seller_id', o.id
  FROM public.orders AS o WHERE o.seller_id IS NULL
  UNION ALL
  SELECT 'orders.total', o.id
  FROM public.orders AS o WHERE o.total IS NULL
  UNION ALL
  SELECT 'order_items.order_id', i.id
  FROM public.order_items AS i WHERE i.order_id IS NULL
  UNION ALL
  SELECT 'order_items.quantity', i.id
  FROM public.order_items AS i WHERE i.quantity IS NULL
  UNION ALL
  SELECT 'order_items.price', i.id
  FROM public.order_items AS i WHERE i.price IS NULL
  UNION ALL
  SELECT 'order_payments.order_id', p.id
  FROM public.order_payments AS p WHERE p.order_id IS NULL
  UNION ALL
  SELECT 'order_payments.seller_id', p.id
  FROM public.order_payments AS p WHERE p.seller_id IS NULL
  UNION ALL
  SELECT 'order_payments.amount_cents', p.id
  FROM public.order_payments AS p WHERE p.amount_cents IS NULL
  UNION ALL
  SELECT 'order_payments.outcome', p.id
  FROM public.order_payments AS p WHERE p.outcome IS NULL
  UNION ALL
  SELECT 'orders.customer_name', o.id
  FROM public.orders AS o WHERE o.customer_name IS NULL
  UNION ALL
  SELECT 'orders.customer_phone', o.id
  FROM public.orders AS o WHERE o.customer_phone IS NULL
  UNION ALL
  SELECT 'orders.channel', o.id
  FROM public.orders AS o WHERE o.channel IS NULL
  UNION ALL
  SELECT 'orders.status', o.id
  FROM public.orders AS o WHERE o.status IS NULL
  UNION ALL
  SELECT 'orders.payment_status', o.id
  FROM public.orders AS o WHERE o.payment_status IS NULL
  UNION ALL
  SELECT 'orders.payment_method', o.id
  FROM public.orders AS o WHERE o.payment_method IS NULL
  UNION ALL
  SELECT 'orders.delivery_status', o.id
  FROM public.orders AS o WHERE o.delivery_status IS NULL
  UNION ALL
  SELECT 'order_items.name', i.id
  FROM public.order_items AS i WHERE i.name IS NULL
  UNION ALL
  SELECT 'order_payments.gateway', p.id
  FROM public.order_payments AS p WHERE p.gateway IS NULL
  UNION ALL
  SELECT 'order_payments.provider_txn', p.id
  FROM public.order_payments AS p WHERE p.provider_txn IS NULL
),
required_null_summary AS (
  SELECT field_name, count(*)::bigint AS finding_count,
         (SELECT string_agg(x.id::text, ', ' ORDER BY x.id)
          FROM (SELECT rn.id FROM required_nulls AS rn
                WHERE rn.field_name = required_nulls.field_name
                ORDER BY rn.id LIMIT 5) AS x) AS sample_ids
  FROM required_nulls
  GROUP BY field_name
),
fk_metadata AS (
  SELECT c.oid, format('%I.%I:%I', ns.nspname, tbl.relname, c.conname) AS label
  FROM pg_constraint AS c
  JOIN pg_class AS tbl ON tbl.oid = c.conrelid
  JOIN pg_namespace AS ns ON ns.oid = tbl.relnamespace
  WHERE c.contype = 'f'
    AND ns.nspname IN ('public', 'auth')
    AND (
      NOT c.convalidated
      OR EXISTS (
        SELECT 1
        FROM pg_trigger AS t
        WHERE t.tgconstraint = c.oid
          AND t.tgisinternal
          AND t.tgenabled = 'D'
      )
    )
),
demo_test_sellers AS (
  SELECT s.id
  FROM public.sellers AS s
  WHERE lower(coalesce(s.store_name, '') || ' ' ||
              coalesce(s.store_slug, '') || ' ' ||
              coalesce(s.email, '')) ~
        '(paytest|demo|test|sample|fixture|seed|@example[.]com$|@test[.])'
),
demo_test_orders AS (
  SELECT o.id
  FROM public.orders AS o
  WHERE lower(coalesce(o.notes, '')) ~
        '(paytest|demo|test fixture|seeded fixture|sample order)'
     OR lower(coalesce(o.customer_name, '')) ~ '^(demo|test|sample)([ -]|$)'
),
demo_test_payments AS (
  SELECT p.id
  FROM public.order_payments AS p
  WHERE lower(coalesce(p.provider_txn, '')) ~ '(paytest|demo|test|fixture|seed)'
),
findings AS (
  SELECT 'duplicate_seller_emails'::text AS check_name, count(*)::bigint AS finding_count,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM duplicate_seller_emails ORDER BY id LIMIT 5) q) AS sample_ids
  FROM duplicate_seller_emails
  UNION ALL
  SELECT 'duplicate_auth_emails', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM duplicate_auth_emails ORDER BY id LIMIT 5) q)
  FROM duplicate_auth_emails
  UNION ALL
  SELECT 'order_total_mismatches', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM order_total_mismatches ORDER BY id LIMIT 5) q)
  FROM order_total_mismatches
  UNION ALL
  SELECT 'payment_amount_differences_all_outcomes', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM payment_amount_differences_all_outcomes ORDER BY id LIMIT 5) q)
  FROM payment_amount_differences_all_outcomes
  UNION ALL
  SELECT 'paid_payment_amount_mismatches', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM paid_payment_amount_mismatches ORDER BY id LIMIT 5) q)
  FROM paid_payment_amount_mismatches
  UNION ALL
  SELECT 'orphan_order_items', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM orphan_order_items ORDER BY id LIMIT 5) q)
  FROM orphan_order_items
  UNION ALL
  SELECT 'orphan_order_payments', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM orphan_order_payments ORDER BY id LIMIT 5) q)
  FROM orphan_order_payments
  UNION ALL
  SELECT 'orders_without_seller', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM orders_without_seller ORDER BY id LIMIT 5) q)
  FROM orders_without_seller
  UNION ALL
  SELECT 'sellers_without_store_config', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM sellers_without_store_config ORDER BY id LIMIT 5) q)
  FROM sellers_without_store_config
  UNION ALL
  SELECT 'sellers_without_public_store_slug', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM sellers_without_public_store_slug ORDER BY id LIMIT 5) q)
  FROM sellers_without_public_store_slug
  UNION ALL
  SELECT 'unvalidated_or_disabled_foreign_keys', count(*)::bigint,
         (SELECT string_agg(label, ', ' ORDER BY label)
          FROM (SELECT label FROM fk_metadata ORDER BY label LIMIT 5) q)
  FROM fk_metadata
  UNION ALL
  SELECT 'demo_or_test_sellers', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM demo_test_sellers ORDER BY id LIMIT 5) q)
  FROM demo_test_sellers
  UNION ALL
  SELECT 'demo_or_test_orders', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM demo_test_orders ORDER BY id LIMIT 5) q)
  FROM demo_test_orders
  UNION ALL
  SELECT 'demo_or_test_payments', count(*)::bigint,
         (SELECT string_agg(id::text, ', ' ORDER BY id)
          FROM (SELECT id FROM demo_test_payments ORDER BY id LIMIT 5) q)
  FROM demo_test_payments
  UNION ALL
  SELECT 'required_null:' || field_name, finding_count, sample_ids
  FROM required_null_summary
)
SELECT check_name, finding_count, coalesce(sample_ids, '') AS sample_row_ids
FROM findings
ORDER BY check_name;
