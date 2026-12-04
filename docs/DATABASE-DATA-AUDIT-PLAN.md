# Data audit and single-split plan (item 6)

Board item: "فحص البيانات وتنظيفها (خطة فصل واحدة)".
Audit target: production database for `orderly`.
Method: read-only SQL only. No cleanup, archive creation, schema change, or data mutation is included in this PR.

## 1. Current audit evidence

### 1.1 Execution record

- Source: `scripts/data-audit-readonly.sql` from this branch (Item 6 PR #7, head before this documentation revision: `4a567a46fc5441fd945084399846b98ed36d70a7`).
- Actual invocation: Supabase read-only SQL execution, `execute_sql(project_id="orderly", query=<exact contents of scripts/data-audit-readonly.sql>)`. The statement was a single `WITH ... SELECT`; it performed no writes.
- Audit query submitted: **2026-12-04 13:30:18.467 UTC**.
- Per-seller breakdown submitted separately: **2026-12-04 13:31:04.460 UTC**.
- Result: **69 check rows** returned. This is the assistant's own production read-only run, not the seeded CI run.
- Human CLI equivalent, when a production read-only connection is available: `psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -At -F'|' -f scripts/data-audit-readonly.sql`. Never omit `-v ON_ERROR_STOP=1`.

### 1.2 Actual output summary (69 rows)

The live SQL output returned the following exact check counts:

| Check | Count | Sample |
| --- | ---: | --- |
| duplicate auth.users email | 0 | 0 of 0 |
| duplicate help_tickets claim_secret | 0 | 0 of 0 |
| duplicate orders public_id | 0 | 0 of 0 |
| duplicate products name per seller | 0 | 0 of 0 |
| duplicate sellers email | 0 | 0 of 0 |
| duplicate sellers store_slug | 0 | 0 of 0 |
| unvalidated/disabled FK metadata | 0 | 0 of 0 |
| order total differs from items + shipping - discount | 0 | 0 of 0 |
| paid order without paid payment | 0 | 0 of 0 |
| paid payment amount differs from order total | 0 | 0 of 0 |
| payment amount differs from order total (all outcomes) | 2 | 2 of 2 |
| unpaid order with paid payment | 2 | 2 of 2 |
| unresolved payment exception in last 24h | 0 | 0 of 0 |
| audit_log.actor -> auth.users orphan | 4 | 4 of 4: audit row IDs 1, 2, 3, 4 |
| all other checked orphan relationships | 0 | 0 of 0 |
| all checked required-column NULLs | 0 | 0 of 0 |
| sellers missing public store slug (informational) | 9 | 5 of 9 |
| sellers missing store config (informational) | 7 | 5 of 7 |
| expired password_reset_codes | 1 | 1 of 1 |
| expired signup_codes | 3 | 3 of 3 |
| expired unverified admin_email_codes | 19 | 5 of 19 |
| other stale checks (pending sellers, platform events, rate limits, old unpaid orders, waiting support) | 0 | 0 of 0 |
| test-data orders owned by candidate test sellers | 289 | 5 of 289 |
| test-data candidate sellers | 4 | 4 of 4 |

The 23 expired one-time codes are the sum of 3 signup codes, 1 password-reset code, and 19 expired unverified admin email codes. Expired-code findings are review candidates, not permission to delete.

### 1.3 Table totals from the same audit output

| Table | Rows |
| --- | ---: |
| orders | 289 |
| sellers | 10 |
| products | 2 |
| order_items | 289 |
| order_payments | 5 |
| leads | 11 |
| customers | 1 |

### 1.4 Test-seller IDs and dependent-row counts as of this run

The audit identified four candidate test sellers. The following expanded read-only run completed at **2026-12-04T16:11:48Z UTC**, against commit `5e47cb491965c8b4251ef5f5cda0005cf69d4ab2`, using `scripts/data-audit-readonly.sql` inside `BEGIN READ ONLY`. It exited 0 and returned 87 rows. Seller labels S1-S4 are stable labels for this table only; no production identifiers are included.

| Seller | Orders | Products | Leads | Payments | coupon_uses | payment_exception_notifications | platform_connections | platform_pull | platform_requests | seller_gateways | seller_plans |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S1 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| S2 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| S3 | 286 | 0 | 0 | 0 | 0 | 0 | 2 | 1 | 0 | 0 | 0 |
| S4 | 3 | 1 | 11 | 5 | 0 | 3 | 1 | 1 | 0 | 1 | 0 |
| **Total** | **289** | **1** | **11** | **5** | **0** | **3** | **3** | **2** | **0** | **1** | **0** |

Additional tables in the same 15-table dependency scope:

| Table | S1 | S2 | S3 | S4 | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| help_tickets | 0 | 0 | 0 | 0 | 2 |
| platform_events | 0 | 0 | 286 | 1 | 287 |
| store_configs | 0 | 0 | 1 | 1 | 3 |
| seller_sources | 0 | 1 | 1 | 1 | 7 |

The S1-S4 columns count rows owned by those four candidate sellers only. The Total column is the whole-table row count from the same run, including rows belonging to sellers outside S1-S4; therefore the per-candidate values are not expected to sum to the whole-table total.

**Evidence stamp:** run UTC `2026-12-04T16:11:48Z`; SQL commit `5e47cb491965c8b4251ef5f5cda0005cf69d4ab2`; 87 rows; exit 0; transaction mode `READ ONLY`.

**The proposed cut follows this audit output. These four seller IDs and their counts are a snapshot as of the timestamps above, not permanent identities or a standing authorization.** Re-run the audit and revalidate seller ownership immediately before any future approved archive operation. The 80% volume rule and multilingual markers are candidate-detection heuristics, not proof by themselves.

The remaining product (1 of 2) belongs to a seller outside the four candidate IDs and is excluded from this split. The audit reports all 289 orders as owned by the four candidates.

### 1.5 Financial and audit-log exceptions

- Two unpaid orders have a paid payment row. Order IDs: `[redacted production UUID]` and `[redacted production UUID]`.
- Two payment rows have an amount differing from their order total when all payment outcomes are considered. They require provider/refund/partial-payment context before any action; the audit does not authorize changing amounts or payment state.
- Four `audit_log` rows have an `actor` value without a matching `auth.users` row. The audit schema intentionally does not enforce an actor FK; preserve append-only history unless an independently approved retention process says otherwise.

### 1.6 Output excerpts from the production run

The SQL returned 69 rows. Representative exact rows:

```text
{"check_name":"money: payment amount differs from order total (all outcomes)","finding_count":2,"samples":"2 of 2: [redacted production UUID], [redacted production UUID]"}
{"check_name":"money: unpaid order with paid payment","finding_count":2,"samples":"2 of 2: [redacted production UUID], [redacted production UUID]"}
{"check_name":"orphan: audit_log.actor->auth.users","finding_count":4,"samples":"4 of 4: 1, 2, 3, 4"}
{"check_name":"table total: orders","finding_count":289,"samples":"total rows"}
{"check_name":"table total: sellers","finding_count":10,"samples":"total rows"}
{"check_name":"table total: products","finding_count":2,"samples":"total rows"}
{"check_name":"table total: order_items","finding_count":289,"samples":"total rows"}
{"check_name":"table total: order_payments","finding_count":5,"samples":"total rows"}
{"check_name":"table total: leads","finding_count":11,"samples":"total rows"}
{"check_name":"table total: customers","finding_count":1,"samples":"total rows"}
{"check_name":"test-data: orders owned by candidate test sellers","finding_count":289,"samples":"5 of 289: [redacted production UUID], [redacted production UUID], [redacted production UUID], [redacted production UUID], [redacted production UUID]"}
{"check_name":"test-data: sellers matching multilingual/test markers or dominant order volume","finding_count":4,"samples":"4 of 4: [redacted production UUID], [redacted production UUID], [redacted production UUID], [redacted production UUID]"}
```

### 1.7 CI verification (separate from production evidence)

GitHub Actions run **47341733525**, commit `4a567a46fc5441fd945084399846b98ed36d70a7`, executed `npm run test:data-audit` against the seeded PostgreSQL test database on **2026-12-04 13:16:19 UTC**. It returned 69 check rows and passed **7/7** checks, including `psql -v ON_ERROR_STOP=1`, all seven table totals, the `N of total` sample format, the Arabic/volume test-data fixture, and the unpaid-order/paid-payment fixture. These seeded CI results verify the test harness; they are not the production audit results above.

## 2. The single split

One cut, made once, in one direction: **archive candidate test-seller data out of the live tables while keeping all non-candidate seller data live.** This is one coordinated split, not a series of unrelated per-table cleanups.

The current audit identifies the four candidate seller IDs in §1.4. The proposed archive scope covers their rows across all 15 tables in the SQL per-seller dependency inventory: `orders`, `products`, `leads`, `order_payments`, `help_tickets`, `platform_events`, `store_configs`, `seller_sources`, `coupon_uses`, `payment_exception_notifications`, `platform_connections`, `platform_pull`, `platform_requests`, `seller_gateways`, and `seller_plans`. The historical run separately recorded 289 `orders`, 289 related `order_items`, 5 `order_payments`, 11 `leads`, and 1 `products`; these historical totals are not a complete count of the 15-table dependency inventory. The expanded run recorded per-seller counts for all seven newer tables (`coupon_uses`, `payment_exception_notifications`, `platform_connections`, `platform_pull`, `platform_requests`, `seller_gateways`, and `seller_plans`) in the populated table in §1.4. Those counts come from run `2026-12-04T16:11:48Z` UTC on SQL commit `5e47cb491965c8b4251ef5f5cda0005cf69d4ab2`; they were not part of the earlier 69-row audit and must not be treated as zero for that earlier run. Re-run the expanded read-only inventory immediately before execution and record each seller's count for every table; include every nonzero dependent row in the reversible archive scope, with seller label/ID and exact count. The counts in this table are a dated snapshot, not authorization to archive. Candidate test-seller classification is valid for at most seven days from its evidence timestamp. Re-check it at least every seven days, immediately before any approved archive operation, and sooner whenever seller profile, order, payment, gateway, or platform data changes; evidence older than seven days must not be used to authorize or scope an archive.

No archive is performed by this PR. Before any future operation, map every FK-dependent table from the current catalog, including refunds and any newly added dependent tables; do not rely only on the abbreviated list above. Then take and verify a fresh encrypted backup. If Ahmed separately approves the exact archive operation, copy all scoped rows into a reversible archive with constraints and provenance preserved, verify row counts and checksums, and only then remove the corresponding live rows in one transaction using dependency-safe ordering. Keep the four storefronts closed through an existing supported status/control and verify that no new orders can be created for them.

**Step 3 after the approved split:** re-run `scripts/data-audit-readonly.sql` with `psql -X -v ON_ERROR_STOP=1` (or the same read-only Supabase SQL execution method). Expected result for the split-owned records: orders 0, order_items 0, order_payments 0, leads 0, test-seller candidate rows 0, and no newly introduced orphans. Reconcile any remaining products against the current seller ownership rather than expecting the total products table to be zero; the one non-candidate seller product is intentionally retained.

Rollback: restore archived rows in reverse dependency order from the verified archive, inside a controlled transaction, then rerun the same read-only audit and compare the expected counts/checksums. The exact rollback script must be prepared and tested against an isolated copy before Ahmed approves any production execution.

### 2.1 Mandatory pre-flight gates immediately before the split

The dated audit above is historical evidence, not a go/no-go snapshot. The split must not start until every gate below passes during the same approved maintenance window. If a check is unavailable, ambiguous, or fails, stop and defer the split.

1. **Recent webhook activity.** Identify the actual webhook inbox, delivery, retry, and provider-event tables from the current schema and application code. With read-only queries, inspect pending, processing, retrying, unresolved failed, and recently delivered events associated with the candidate sellers and their orders. Cover at least the previous 24 hours and the provider's documented maximum retry/redelivery window, whichever is longer. Record counts and opaque event IDs only. Do not assume `platform_events` is the complete webhook ledger unless verified against the current schema and application code. Any in-flight or unresolved event blocks the split.
2. **Non-test sessions.** Inspect active sessions using the current auth/session schema and supported session metadata. Identify any active session belonging to a real, non-test user associated with a candidate seller, or capable of creating orders or changing seller data. Do not classify sessions as test based only on email/store-name markers. If ownership or test status cannot be established, treat the session as non-test and block the split. This plan does not revoke sessions.
3. **Fresh audit rerun.** Immediately before the approved split, rerun the full `scripts/data-audit-readonly.sql` audit and the dependent-row/FK inventory with read-only access. Capture the UTC timestamp, exact SQL commit SHA, all check counts, candidate seller IDs, dependent-row counts, financial exceptions, orphan findings, webhook findings, and session findings. Reconcile every difference from the historical snapshot. Revalidate seller identity and ownership with independent evidence; heuristics alone are insufficient. The fresh audit must be reviewed and explicitly accepted before execution.

Attach the pre-flight record to the change approval. It expires if new webhook activity arrives, a relevant session appears, the candidate set changes, or the split is delayed beyond its approved maintenance window. Repeat affected checks and the full audit if any of those conditions occur. These are verification gates only: this PR performs no data movement, session revocation, webhook acknowledgement, or cleanup.
## 3. Proposed cleanup / review list (each requires Ahmed's explicit approval)

| # | action | current rows | risk | proposed handling |
| --- | --- | ---: | --- | --- |
| C1 | Archive the four candidate test sellers' dependent data as the single split | 289 orders, 289 items, 5 payments, 11 leads, 1 product | High | Revalidate identity and FK graph; archive reversibly with checksum/count verification |
| C2 | Expired one-time codes | 23 | Medium | Confirm retention/security policy first; prepare a separate rollback/export |
| C3 | Two unpaid orders with paid payment rows | 2 orders | Critical | Reconcile provider evidence and payment state; archive with C1 only if confirmed test artifacts |
| C4 | Two payment/order amount mismatches across all outcomes | 2 payment rows | Critical | Inspect payment/refund/partial-payment context; do not edit financial records from this audit alone |
| C5 | Four audit_log actor orphans | 4 | High | Keep append-only history; no deletion proposed |
| C6 | Sellers missing store slug/config | 9 / 7 | Low/Medium | Informational review only; do not auto-create config or mutate seller state |
| C7 | Stale events, rate limits, pending sellers, unpaid orders, waiting support tickets | 0 in each current check | Low | No cleanup indicated by this run |

No cleanup runs until Ahmed approves specific rows/actions. Any destructive or data-moving action requires its own exact change description, tested rollback, and separate explicit approval. Approval for one item does not authorize another.

## 4. What this plan does not touch

Auth users, schema, RLS/policies/triggers, functions, Storage objects, secrets, application code, deployments, or any seller outside the four candidate IDs. This PR contains only a read-only audit and a plan. It creates no archive schema and performs no INSERT, UPDATE, DELETE, migration, or production cleanup.

## 5. Schema-derived rules and inferred rules

### Read directly from migrations/schema

- `platform_events` has composite primary key `(seller_id, platform, external_id)`; it has no `id` column.
- `push_subscriptions` primary key is `endpoint`; its user reference is `admin_user`.
- `seller_sources` primary key is `seller_id`; it has no `id` column.
- `rate_limits` primary key is `key_hash`; the key is intentionally withheld from output.
- `order_payments.amount_cents` is integer cents; payment `outcome` is constrained by migrations.
- `orders.payment_status` includes unpaid/partial/paid/refunded.
- `help_tickets.claim_secret` is required; duplicate detection emits ticket row IDs only.
- Required-column NULL checks are based on actual NOT NULL declarations; FK metadata checks read the PostgreSQL catalogs.

### Inferred audit rules (not database constraints)

- Duplicate seller/auth email comparison uses `public.canonical_email`, defined in migration 0017.
- Order total expectation is `sum(item price * quantity) + shipping_fee - discount`; this is an application/business invariant.
- Payment amount comparison uses stored order total converted to cents. Refunds, partial payments, fees, and exception states require manual interpretation.
- Multilingual test/demo markers and the 80% order-volume threshold are triage heuristics, not proof that a seller is test data.
- Staleness thresholds (7/30/90 days) are review heuristics, not retention authorization.
- The four seller IDs in §1.4 are the output of this dated run only; they must be revalidated before the split.

## 6. Risks and proposed actions

| Finding class | Proposed action | Risk |
| --- | --- | --- |
| Candidate test sellers and dependent rows | Revalidate, then archive together in the one reversible split | High: heuristic false positives could move real commerce data |
| Unpaid order with paid payment | Reconcile provider event and preserve payment evidence | Critical: financial state/refund implications |
| Payment amount mismatch | Inspect gateway/refund/partial-payment semantics before action | Critical: changing amounts can corrupt financial records |
| Expired one-time codes | Apply only an approved retention rule with rollback/export | Medium: security evidence may be needed |
| audit_log actor orphans | Retain append-only history | High: deletion weakens audit trail |
| Missing store slug/config | Manual review; no automatic repair | Medium: could change storefront routing/defaults |
| Broken FK metadata or orphan rows | Repair only after relationship-specific review | Critical |
 
## Production ad hoc SQL execution safety

The production audit connection ran as database role **`postgres`** through the Supabase pooler (Supavisor). This role bypasses RLS and is not least-privilege. The pooler drops startup options, so a `PGOPTIONS` read-only setting is not an effective safeguard on this connection; a probe write succeeded when relying on that setting. The explicit `BEGIN READ ONLY` transaction was enforced and rejected the same probe write.

The audit SQL file enforces read-only execution by opening its own `BEGIN READ ONLY;` transaction, running an in-file negative-control write attempt that must be rejected, and ending with `ROLLBACK;`. The checker also runs an independent write attempt in its own read-only transaction and requires PostgreSQL to reject it. The audit output emits `current_user` for role visibility; the SQL does not assert `current_setting('transaction_read_only') = 'on'`. Invoke it with `psql -X -v ON_ERROR_STOP=1`; never rely on session startup options or RLS to make this elevated role read-only. This transaction guard limits this audit execution but does not make the `postgres` role least-privilege. A dedicated read-only database role or permission change requires a separate reviewed change and explicit approval. No credential, role, grant, or production setting is changed by this plan.
 
## Gateway test-mode evidence required before C1

For the candidate seller associated with five payment rows, C1 is blocked until the payment
gateway itself proves that all five transactions were created in its sandbox/test environment.
Required evidence, matched one-to-one to the five local payment rows:

1. Provider dashboard or API evidence explicitly identifying the account/environment as test
   or sandbox.
2. Each local payment row mapped to its provider transaction reference; redact references in
   review artifacts.
3. Provider-side status, currency, amount, and event timestamps reconciled to the local rows.
4. Provider webhook/delivery history showing test-mode events, retries, and unresolved delivery
   states for those transactions.
5. Provider-side confirmation that none of the five transactions settled or captured as a live
   charge.

A local test flag, seller/store name, test-looking reference, or application configuration alone
is insufficient. If provider-side evidence is unavailable for even one of the five transactions,
exclude that seller's payment/order data from C1 pending independent verification.
