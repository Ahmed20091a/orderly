# Data audit and single-split plan (item 6)

Board item: "فحص البيانات وتنظيفها (خطة فصل واحدة)".
Date: 2026-12-04 (EET). Target: production database of orderly-eg.
Method: read-only. Every number below comes from `scripts/data-audit.sql`, run against production
at 2026-12-04 12:11 UTC. **Nothing was deleted or changed. No cleanup runs without Ahmed's explicit go-ahead.**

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


## 5. Combined review notes retained from the independent plan

### Additional audit limitations and risk controls

The companion SQL in this branch retains the FK metadata check from the first plan and adds
identifier-only sample output, table totals, test-seller heuristics including Arabic markers and
order concentration, order/payment state mismatches, duplicate public IDs and claim secrets, and
staleness checks. It does not emit names, email addresses, phone numbers, addresses, codes, hashes,
payment amounts, or provider transaction references.

The test-data candidate rule is intentionally a review flag, not an automatic classification:
seller labels are matched across Arabic and Latin markers, and a seller with at least 80% of all
orders (with a minimum threshold of 50) is also flagged. This is why the high-volume Shopify test
seller is not silently missed. The live audit evidence in this document is the source of the
candidate seller IDs; the SQL output only emits IDs and counts.

| Finding class | Proposed action | Risk |
|---|---|---|
| Seller/order test-data candidates | Verify each seller against the single-split definition and preserve the rows in an archive before any approved move | High: false positives could move genuine orders or financial records |
| Unpaid order with a paid payment row | Reconcile the provider callback and preserve the payment record; do not rewrite state without evidence | Critical: financial state and refunds may be affected |
| Expired signup/reset/admin codes | Consider deletion only after verifying expiry semantics and retention requirements | Medium: code records are security-related evidence |
| audit_log actor without auth user | Keep the append-only history; do not delete or rewrite it | High: audit integrity |
| Duplicate public IDs / claim secrets | Investigate uniqueness assumptions and affected lookup paths before correction | High: public references and ticket access may be affected |
| Stale rate limits, tickets, platform events, pending sellers/orders | Apply documented retention policy; do not infer deletion from age alone | Medium to High depending on record class |
| Unvalidated/disabled foreign-key metadata | Investigate constraint state; any validation or repair needs a separate reviewed change | Critical: referential integrity may not be enforced |

The live counts and proposed split above were read from the independent Item 6 audit run recorded
in this document. The revised SQL has not been re-run against production in this PR; matching
those counts is therefore UNVERIFIED until a fresh SELECT-only run is recorded.

### Execution boundary

The audit remains a single audit-and-split plan, not a sequence of automatic cleanup operations.
No cleanup is run by the SQL. Every proposed archive, delete, merge, reassignment, or correction
requires Ahmed's explicit approval of the exact affected rows and a separate rollback plan.
