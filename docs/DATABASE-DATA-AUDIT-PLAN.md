# Data audit and single-split plan (item 6)

## 1. What the audit found

### 1.1 Orphans (rows pointing at a row that no longer exists)

| check | count |
| --- | --- |
| orders -> sellers | 0 |
| order_items -> orders | 0 |
| order_payments -> orders | 0 |
| order_payments -> sellers | 0 |
| products -> sellers | 0 |
| leads -> sellers | 0 |
| help_messages -> help_tickets | 0 |
| help_tickets -> sellers | 0 |
| platform_events -> orders / sellers | 0 / 0 |
| push_subscriptions -> users | 0 |
| seller_sources / store_configs -> sellers | 0 / 0 |
| sellers -> auth.users | 0 |
| **audit_log.actor -> auth.users** | **4** |

The only orphan is `public.audit_log` rows 1-4, actor `3f053cec-15cf-4cb8-bbd9-7a3c9c25d7f6`, written
2026-11-29/30 - the test account that was deleted afterwards. `audit_log.actor` has no foreign key on
purpose, so the rows are legal history, not corruption. Recommendation: keep them. An audit log that
gets edited is worth less than one with four dangling actors.

### 1.2 Duplicates

| check | count |
| --- | --- |
| auth.users by email | 0 |
| sellers by email | 0 |
| sellers by store_slug | 0 |
| orders by public_id | 0 |
| products by name per seller | 0 |
| help_tickets by claim_secret | 0 |

No duplicates anywhere. Two sellers share the store name "متجر النور" and three share "احمد", but names
are not unique keys and both accounts are separate, so this is not a duplicate.

### 1.3 Money consistency

| check | count |
| --- | --- |
| order total != sum(items) | 0 |
| paid order with no paid payment row | 0 |
| **unpaid order with a paid payment row** | **2** |
| negative total / shipping / discount | 0 |
| payment problems in the last 24h | 0 |

The first check now includes shipping and discount (`total = sum(price*qty) + shipping_fee - discount`);
before that fix it reported 2 false positives, which were simply orders with a shipping fee.

The 2 real rows are the documented test-callback artifacts from `docs/RUNNING-RECORD.md`:
- order `c4a35807-d26c-4d73-bff5-75b9006850c2` (public `29805bc2...`), seller `e45e6402`, payment `143caaa6...`, paymob_order 999000112
- order `dded5981-87eb-47ac-aa3b-6d07c98311c5` (public `2ed2c031...`), seller `e45e6402`, payment `1f7e57a8...`, paymob_order 669292307

Both sit on the test-payments seller, `review_status = pending`, and the running record already says how
they were produced (a Paymob test callback that marked the payment paid while the order stayed unpaid).

### 1.4 Stale rows

| check | count |
| --- | --- |
| sellers pending > 7 days | 0 |
| unpaid new orders > 30 days | 0 |
| **expired signup_codes** | **3** |
| **expired password_reset_codes** | **1** |
| rate_limits > 2 days | 0 |
| **admin_email_codes expired > 1 day** | **19** |
| waiting_support tickets > 7 days | 0 |
| platform_events > 90 days | 0 |

Expired one-time codes are the only real junk: 23 rows that can never be used again. They are harmless
(codes are checked against `expires_at`) but they are the only thing in the database that is genuinely
dead weight.

### 1.5 Where the data actually lives (10 sellers)

| seller id | store | slug | status | orders | products | leads |
| --- | --- | --- | --- | --- | --- | --- |
| 2a858b03-2bea-4613-90bd-122ad2a78b9f | متجر اختبار شوبيفاي | - | active | **286** | 0 | 0 |
| e45e6402-bf5e-4680-b66d-ca46bc6391d9 | متجر اختبار المدفوعات | paytest3 | active | **3** | 1 | **11** |
| 03e30f5f-b630-4dc2-bb49-4a7d966ac2c3 | متجر تشخيص التسجيل | - | active | 0 | 0 | 0 |
| 195b0dcd-106a-4119-a311-c9068de561c2 | متجر اختبار التسجيل | - | pending | 0 | 0 | 0 |
| c23a9e8b-277b-4fc2-8465-c90f3996ce25 | الهدي | - | active | 0 | **1** | 0 |
| 10d9a4e8 / 2e4a7628 / 6ccd92df | احمد (x3) | - | active | 0 | 0 | 0 |
| baf2e01b / c149f66e | متجر النور (x2) | - | active | 0 | 0 | 0 |

Totals: orders 289, order_items 289, order_payments 5, customers 1, leads 11, platform_events 287,
audit_log 163, rate_limits 251, storage objects 0.

**The single fact that decides the whole plan: all 289 orders, all 11 leads and 4 of the 5 payment rows
belong to two test sellers. Production has zero real orders today.** Everything else is accounts with no
data behind them, plus one real product (الهدي).

## 2. The single split

One cut, made once, in one direction: **test data leaves the live tables, real data stays.** Not a
per-table cleanup, not a series of deletions.

Definition of the cut: a seller is *test* if it was created to test the platform, i.e.
`2a858b03` (شوبيفاي), `e45e6402` (المدفوعات), `03e30f5f` (تشخيص التسجيل), `195b0dcd` (اختبار التسجيل).
Every row that hangs off those four sellers is test data.

Step 1 (reversible, no deletion): create schema `archive_2026_12` with the same table shapes, and move
the test rows into it with `INSERT ... SELECT` + `DELETE ... WHERE seller_id IN (...)` inside one
transaction, in dependency order (order_items, order_payments, leads, products, platform_events,
orders). Row counts before and after must match the audit numbers above.
Step 2: the four test sellers get `status = 'archived'` (or stay as they are - their rows are gone either
way), and their storefronts stay closed so no customer can order into an archived seller.
Step 3: re-run `scripts/data-audit.sql`. Expected result: orders 0, order_items 0, order_payments 0,
leads 0, orphans 0, duplicates 0, money checks 0.

Rollback: `INSERT ... SELECT` back from `archive_2026_12` in reverse order. Nothing is destroyed, and a
fresh backup artifact is taken immediately before step 1 (the `db-backup` workflow already produces one).

## 3. Proposed cleanup list (each needs Ahmed's explicit go-ahead)

| # | action | rows | risk | why |
| --- | --- | --- | --- | --- |
| C1 | archive the four test sellers' data (section 2) | 289 orders, 289 items, 5 payments, 11 leads, 1 product | low, reversible | the whole live dataset is test data |
| C2 | delete expired one-time codes | 23 (signup 3, reset 1, admin 19) | none | unusable by definition |
| C3 | the 2 unpaid-with-paid-payment orders | 2 orders, 2 payments | none | they go with C1; if C1 is refused, resolve them explicitly instead |
| C4 | audit_log rows 1-4 (dangling actor) | 4 | none | **recommend keeping** - history, not junk |
| C5 | pending test seller `195b0dcd` (created by me today) | 1 seller | none | it was a signup test |
| C6 | platform_events 287 / rate_limits 251 / audit_log 163 | - | - | **recommend keeping**, nothing stale |

Order of execution if approved: backup -> C1 -> verify -> C2 -> C5 -> re-run audit -> report numbers.
C2 and C5 are independent of C1 and can be skipped without affecting it.

## 4. What this plan does not touch

Auth users (12), the schema, RLS/policies/triggers, code, storage (0 objects), and any seller account
that holds no data. No table is dropped, no column changed, no code deploys with this.

## 5. Audit implementation, schema-derived rules, and runtime

The companion `scripts/data-audit-readonly.sql` is a single read-only statement. The runner
invokes `psql -X -v ON_ERROR_STOP=1`; any SQL error fails the test/run instead of returning
an empty or partial report. The SQL performs no temporary-table creation, explicit locks,
or data writes. It reports table totals and count plus up to five row identifiers per finding;
sample labels state `N of total`. Sensitive rate-limit keys and customer fields are never
printed.

**Expected runtime:** under 2 seconds for the current observed data size (289 orders, 10 sellers,
and the table totals recorded above). This is an expectation, not a measurement. The seeded CI
run records its own elapsed time; a fresh production run is required to establish production
runtime.

### Rules read directly from migrations/schema

- Seller primary key is `sellers.id`, referencing `auth.users.id`; order rows use
  `orders.id`; order items use `order_items.id`; payments use `order_payments.id`.
- `platform_events` has composite primary key
  `(seller_id, platform, external_id)`; it has no `id` column.
- `push_subscriptions` primary key is `endpoint`; its user reference is `admin_user`.
- `seller_sources` primary key is `seller_id`; it has no `id` column.
- `rate_limits` primary key is `key_hash`; that key is intentionally withheld from output.
- `order_payments.amount_cents` is integer cents; `outcome` is constrained by migrations.
- `orders.payment_status` includes unpaid/partial/paid/refunded.
- `help_tickets.claim_secret` is a required secret value; duplicate detection emits only a ticket row ID.

### Inferred audit rules (not database constraints)

- Duplicate seller/auth email comparison uses `public.canonical_email`, as defined in migration
  0017; the unique identity constraint remains the authority for actual account uniqueness.
- Order total expectation is `sum(item price * quantity) + shipping_fee - discount`. This is
  an application/business invariant, not inferred from a CHECK constraint.
- Payment amount comparison uses the stored order total converted to cents. Refunds, partial
  payments, provider-specific fees, and exception states require manual interpretation; a
  mismatch is a review finding, not an instruction to rewrite a payment.
- Test/demo seller markers (Arabic and Latin) and the 80% order-volume threshold are triage
  heuristics, not definitive proof a seller is test data.
- Staleness thresholds (7/30/90 days) are review heuristics, not retention authorization.
- Required-null checks are selected from columns observed as NOT NULL in migrations; they
  supplement, and do not replace, catalog constraint validation.

### One split and action gate

The single split remains: archive the four identified test sellers' dependent data together,
preserving it reversibly, while leaving the real seller/product/account data in live tables.
The PR contains the plan only. No archive schema, INSERT, DELETE, UPDATE, cleanup, or production
execution is included. Every destructive or data-moving action requires Ahmed's separate,
specific approval and a tested rollback for that exact action.

| Finding | Proposed action | Risk |
|---|---|---|
| Test-seller candidates and dependent rows | Validate identity, then archive as one reversible split | High: heuristic false positives could move real commerce records |
| Unpaid order with paid payment | Reconcile provider event and retain payment evidence | Critical: financial state/refund implications |
| Expired one-time codes | Check retention/security policy before removal | Medium: security evidence may be needed |
| audit_log actor orphans | Retain append-only history | High: deleting weakens audit trail |
| Duplicate public IDs or claim secrets | Investigate uniqueness and dependent lookup paths | High: public references/access may break |
| Stale rate limits/events/tickets/sellers/orders | Apply only an approved retention policy | Medium/High |
| Broken FK metadata or orphan rows | Repair only after relationship-specific review | Critical |
