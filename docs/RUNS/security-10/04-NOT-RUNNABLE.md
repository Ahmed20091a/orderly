# Security item 10 — what is NOT runnable, and why

Everything in this file is stated as not runnable for a specific, checkable reason, with the exact steps for Ahmed (the owner) to run it himself. Nothing here is claimed as done.

## (a) The demo-merchant part — not runnable: Confirm email is ON and there is no genuinely fresh reachable inbox

**Why.** The reviewers' read-only dashboard check (2026-12-05) found **Confirm email ON** for the project. A demo merchant therefore cannot sign in until the confirmation email is opened and the link clicked, which needs a genuinely fresh, reachable inbox. Muse tried two Gmail plus-addresses and both failed:

- `memesnew286+sec10-20261205@gmail.com` — GoTrue signup, 2026-12-05 18:36:56 EET → `500 email_taken` (code 23505).
- `aassddffgghhjjkkll004096+sec10-20261205@gmail.com` — GoTrue signup, 2026-12-05 18:37:24 EET → `500 email_taken` (code 23505).

GoTrue canonicalises Gmail plus-addresses to the base mailbox, and both base mailboxes are already registered in the project (reviewers resolved: a signup on Dec 5 11:53 UTC, unconfirmed, never signed in; and `aassddffgghhjjkkll004096@gmail.com`, confirmed Dec 4). **No user was created by either call, so there is nothing to delete.** A third plus-address of an existing mailbox would fail the same way; a genuinely new mailbox is required.

**Exact steps for Ahmed (owner-only):**

1. Pick a genuinely new email address that is not registered in the project and whose inbox you can open (not a Gmail plus-tag of an existing mailbox).
2. On the live site (`https://orderly-eg.vercel.app`), sign up as a merchant with that email.
3. Open the confirmation email in that inbox and click the confirmation link (Confirm email is ON — without this step the account cannot sign in).
4. Sign in as the new merchant and edit one of the merchant's own orders (for example change `customer_name`).
5. Read the audit back: as admin (AAL2, TOTP), call `admin_audit_log` and find the new `order.edited` row. Its `actor_id` must equal the demo merchant's id.
6. Match the result with the admin panel: open the audit view in the admin panel and confirm the same row shows the same `actor_id`; take a screenshot of the panel showing the row.
7. Delete the demo merchant afterwards in the Supabase dashboard (Auth → Users → the demo account). Audit rows are append-only and are never deleted; the test's audit rows stay in the log as the record of the test.

## (b) The production before/after — not runnable: it needs a production DB session only Ahmed has

**Why.** Proving the gate on real production means running the probe against the live database twice — once on the current production code (BEFORE: a forged direct session must record the forged id) and once after 0144 is applied (AFTER: the same attempt must record null). Both halves need a direct production DB session, which only Ahmed holds. Muse has no production DB access, and the Supabase dashboard sign-in for this item was stopped (the dashboard facts arrived via the reviewers instead). **Forgery was NOT tried on production.** The only production evidence in this pack is code reading (`pg_get_functiondef` by the reviewers) plus their read-only `audit_log` counts (180 rows, 77 with `actor_id`, 103 without). This pack says so explicitly; it does not claim otherwise anywhere.

**Exact command (settings probe, direct side).** Run from a machine with `psql`, with the connection string in an environment variable — never a literal credential URL in a file, a log, or shell history:

```sh
# SUPABASE_DB_URL holds the production connection string. Set it in the shell
# from Ahmed's own credentials; it is never written in a file, a log, or shell
# history. Host: db.<project-ref>.supabase.co, port 5432, sslmode=require.
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/settings_audit_live_probe.sql
```

Expected output on current production code: `PASS direct edit: 1 row, limit 75, actor null` and `PASS claim-set edit: audited once more, actor null (forged claim not trusted, ...)`. Steps 1–2 of that probe prove the null side of the gate for `settings.updated` (the 0125 gate); they do not prove the admin side.

**The admin half (step 5 of the probe file, commented, NOT RUN).** The probe file writes the two selects out and does not execute them, because the probe runs as one direct session:

- (a) Inside a session with `session_user = 'authenticator'` carrying the admin's claims (the `admin_update_settings` call through PostgREST): `select public.trusted_actor();` — must equal the admin id (`auth.uid()`).
- (b) Inside a direct session (even with the admin's claim set): `select public.trusted_actor();` — must be null.

The live admin half (a) is an owner-only run: it needs the admin account with TOTP (`assert_admin_aal2`), then the new `settings.updated` row is read back through `admin_audit_log`. Concretely: as admin (AAL2), call `admin_update_settings` with the current value (a no-op change — do not alter a real setting), then read `admin_audit_log`; the new `settings.updated` row's `actor_id` must be the admin's id. Until that run exists, 0144's admin side is unproven on production.

**The orders before/after on production.** The local forgery probe (`scripts/security-10-forgery-check.mjs`, log `02`) proves the before/after on the embedded test DB only. The production test is ready in `supabase/tests/security-10-forgery-prod.sql` (FIX-02): one transaction, rolled back at the end, touching exactly one throwaway order whose id Ahmed passes on the command line. The ready command, the expected results for the `before` and `after` phases, and who runs it are all in that file's header — Ahmed runs it after reviewing the file. Running the same forgery against production would write real audit rows (append-only, never deleted) and needs a throwaway order on a test store; it must NOT be run without Ahmed's explicit approval, and the test order and its audit rows must be accounted for afterwards. Expected outputs, if Ahmed runs it: BEFORE (pre-0144 production code) a forged direct session records `actor = <forged id>` on `order.edited` / `order.deleted` / `order.payment_transition`; AFTER (0144 applied) the same attempts record actor null (and `order.edited` is not written at all, per the 0116 guard); the gateway control — a merchant editing their own order through PostgREST — records `actor = <merchant id>` in both halves.

## (c) Applying 0144 to production — needs Ahmed's explicit approval

0144 is a file in this pack only. It has not been applied to production. Any application to production needs Ahmed's explicit approval first, and the migration must be tested on a branch first (the local verification in `03-local-checks.log` is that test). The production before/after in (b) above can only be measured once 0144 is applied, which is itself a decision for Ahmed.

## (d) FIX-03 — settle the actor-less rows (prepared, NOT RUNNABLE until Ahmed runs the queries)

The read-only queries are ready in `supabase/tests/security-10-fix03-prod-queries.sql`. Run by Ahmed only, on the production database, after reviewing the file:

```sh
psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/security-10-fix03-prod-queries.sql
```

Rows to settle (from the reviewers' read-only production check, 2026-12-05): `order.deleted` order id 241 (2026-12-05 12:15 UTC, merchant 664a1137's own store, total 0, status new) and 162/163/164 (2026-12-02) — expected one audit row each, `actor_id` NULL; `auth.signin` 2026-12-03 17:38 — expected the sign-in audit row at that time, `actor_id` NULL (failed sign-in, null by design — to be confirmed by the row itself). Record the result for EACH row (id, time, `actor_id`) in the pack; if any row differs (actor non-null, or missing), record that literally instead of forcing a match. Until Ahmed runs these queries, FIX-03 is NOT RUNNABLE for exactly that reason: it needs a direct production session, which only Ahmed holds.
