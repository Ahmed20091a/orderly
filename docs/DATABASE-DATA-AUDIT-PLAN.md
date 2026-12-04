# Item 6: one-phase read-only data audit and cleanup plan

## Scope and execution boundary

This is one bounded audit/cleanup phase. The audit is read-only and must be run with a database role that has SELECT access only. It does not repair data.

- Script: `scripts/data-audit-readonly.sql`
- Output: one row per check, with a finding count and up to five sample row IDs. The foreign-key metadata check reports constraint identifiers instead of row IDs because it checks schema metadata.
- No personal data is printed: no email addresses, names, phone numbers, addresses, notes, provider transaction references, or payment amounts.
- No temporary tables, DDL, DML, `DO` blocks, explicit `LOCK`, advisory locks, or `FOR UPDATE/SHARE` clauses are used.
- PostgreSQL still takes its ordinary implicit AccessShare relation locks for SELECT statements. A literal zero-lock SELECT is not possible in PostgreSQL; this plan introduces no explicit or row-level locking.
- Expected runtime: approximately 1–5 seconds at the last recorded scale (289 orders, 10 sellers, 2 products, 5 payment rows). This is an estimate, not a measured result. The full-table email and relationship scans will take longer as data grows. Record actual runtime when the script is first run.

Do not run cleanup as part of this phase. No database writes, migrations, schema changes, environment changes, or production cleanup are authorized by this plan.

## Rules derived from repository schema and migrations

| Rule | Evidence | Classification |
|---|---|---|
| `sellers.id` is the seller primary key and references `auth.users(id)`; seller email is NOT NULL. | `0001_init.sql` | Read from schema |
| `sellers.email` has no direct unique constraint in `0001_init.sql`. Canonical mailbox uniqueness is enforced on `auth.users.email` by `canonical_email()` and a trigger. | `0001_init.sql`, `0017_one_account_per_email.sql` | Read from schema |
| Email duplicate checks must use `public.canonical_email()`, not plain lowercase alone. | `0017_one_account_per_email.sql` | Read from schema |
| `orders.seller_id` references `sellers.id`; `order_items.order_id` references `orders.id`; `order_payments.order_id` references `orders.id`. | `0001_init.sql`, `0010_gateways.sql` | Read from schema |
| An order total is items subtotal + shipping fee - discount, floored at zero. | `0001_init.sql`, `0008_store_pricing_leads.sql` | Read from trigger/function definitions |
| A successful paid payment should match `round(orders.total * 100)` in `amount_cents`. | `0010_gateways.sql` | Read from payment callback |
| `amount_mismatch` and other payment exception outcomes are intentional recorded exception states, not automatically dirty data. | `0070_payment_exceptions.sql` | Read from schema/function definitions |
| `store_configs.seller_id` is a primary key and FK to sellers, but quote loading falls back to an empty config when no row exists. | `0008_store_pricing_leads.sql` | Read from schema; absence is not automatically an error |
| `sellers.store_slug` is nullable; a seller without a public slug may simply not have published a store. | `0007_storefront_customers.sql` | Read from schema; severity is inferred |
| The seed migration inserts platform settings only; the admin seed is commented out. It does not define demo seller fixtures. | `0002_seed.sql` | Read from migration |
| The labels `paytest`, `demo`, `test`, `sample`, `fixture`, and `seed` are used as search heuristics, not authoritative proof that a row is disposable. The checked seller fields are store name, slug, and email; order fields are notes and customer name; payment field is provider transaction reference. No canonical test-data registry was found in the reviewed migrations. | No canonical fixture registry found in the reviewed migrations | Inferred heuristic |

The script reports both all-outcome payment amount differences and the narrower `paid` subset. Exception outcomes such as `amount_mismatch`, `failed`, `duplicate_paid`, `order_closed`, and `order_mismatch` are expected to differ by design. The script's required-NULL checks cover selected non-null business columns identified in the initial schema and payment migration; they are not yet an exhaustive dynamic scan of every NOT NULL column in every table. PostgreSQL constraints should prevent new NULLs; the audit is intended to detect historical or constraint-bypass anomalies.

## Finding classes, proposed action, and risk

| Finding class | What is counted | Proposed action | Risk note |
|---|---|---|---|
| Duplicate seller emails | Seller rows sharing the canonical email key | Verify account ownership and intended seller identity; retain the legitimate owner and decide whether to correct the duplicate record | High: merging sellers can affect orders, products, gateways, and integrations |
| Duplicate auth emails | Auth users sharing the canonical email key | Inspect trigger history and account state; do not merge or delete automatically | Critical: auth identity changes can lock out users |
| Order total mismatch | Stored total differs from items + shipping - discount, floored at zero | Reconcile each order against its items, shipping, discounts, refunds, and payment history | Critical: changing totals can alter money owed or refund invariants |
| Payment amount differences | Any payment outcome whose recorded amount differs from the linked order total; includes legitimate failed/mismatch/duplicate exception states | Reconcile provider outcome and order history; prioritize `paid` mismatches, do not treat other outcomes as corruption by default | Critical for `paid`; informational/expected for exception outcomes unless independently suspicious |
| Orphan order items / payments | Child row has no parent order | Verify whether an FK was bypassed or parent deletion history exists; preserve evidence before any proposed repair | High: deletion or reassignment can destroy financial/order history |
| Orders without seller | Order's seller reference has no matching seller | Investigate seller/account deletion and FK validity | High: seller ownership and access boundaries may be affected |
| Sellers without store config | Seller has no `store_configs` row | Confirm whether the default empty config is intended; create a config only if an approved product rule requires it | Low: the application explicitly supports an empty-config fallback |
| Sellers without public store slug | Seller has no published slug | Treat as informational unless the seller is expected to have a public store | Low: nullable slug is permitted by schema |
| Unvalidated/disabled FKs | FK is not validated or its internal trigger is disabled | Inspect constraint and trigger state; validate only after a separately approved remediation plan | Critical: integrity guarantees may be bypassed |
| Required NULLs | NULL in the listed required business columns | Identify the exact constraint/history issue; propose row-specific repair only after review | High: required values may be security, ownership, or financial fields |
| Demo/test candidates | Seller/order/payment IDs match marker heuristics | Confirm each candidate with owner/product evidence; preserve anything tied to a real transaction | High: names and references can contain the word "test" in legitimate records |

## Single-phase procedure

1. Koko reviews the SQL and this plan against the exact schema/migration history.
2. Run the SQL using a SELECT-only role against a consistent snapshot. Capture the execution timestamp, runtime, role name (not credentials), database target label, and unmodified output.
3. Classify each finding with an owner and evidence. For marker-based test/demo candidates, manually verify the underlying business context without copying personal data into the report.
4. Ahmed approves or rejects each specific proposed cleanup item in writing. No approval of the audit itself implies cleanup approval.
5. For each approved destructive change, prepare its own row-scoped rollback before execution: export the exact affected rows and dependent references to a protected encrypted backup, record pre-change IDs/counts/checksums, run the minimal change in a transaction, verify invariants, and retain a tested restore path. If the transaction has not committed, ROLLBACK; after commit, restore only the approved row set from the protected backup under a separately approved recovery procedure.
6. Re-run the same read-only audit and compare the before/after evidence. Close only findings that Koko and Ahmed have explicitly accepted as resolved.

## Explicit exclusions

- No automatic deletion, update, merge, reassignment, deduplication, or normalization.
- No changes to constraints, indexes, policies, functions, schema, Supabase settings, or environment variables.
- No cleanup of demo/test data based only on text matching.
- No Storage object cleanup, auth-user deletion, payment/refund correction, or seller merge without its own itemized approval and rollback plan.

## Status

Plan and SQL are proposed for review. No production audit has been run and no data has been changed. Runtime and live findings remain UNVERIFIED until supported by an actual SELECT-only execution record.
