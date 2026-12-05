# Security item 10 — what is NOT runnable, and why

Everything in this file is stated as not runnable for a specific, checkable reason, with the exact steps for Ahmed (the owner) to run it himself. Nothing here is claimed as done.

## (a) The demo-merchant part — DONE on production by the reviewers (see `06-fix01-fix02-prod-evidence.log`)

**What happened.** The reviewers ran the full demo-merchant path on production with a genuinely new email (`omarhamdy20473@gmail.com`, confirmed 18:07Z): created order `b8973027-983c-48e6-870e-806fa765e840` from the store panel, changed payment_status unpaid → paid from the UI, and read back audit rows 249 (`order.edited`) and 250 (`order.payment_transition`), both with `actor_id` = the merchant's own id. Account, store and order were deleted afterwards (0/0/0); rows 249/250 stay in `audit_log` as evidence. This section's old "not runnable" steps are removed — there is nothing left for Ahmed to do here.

**Caveat (kept).** The demo seller row was activated with direct SQL: a new seller is created `pending`, and the DB refuses order creation (error `seller_pending`) until an admin activates the seller with AAL2 — not available to the reviewers. Every other step was from the app UI itself.

**Why Muse could not do it.** The reviewers' read-only dashboard check (2026-12-05) found **Confirm email ON** for the project, and Muse had no genuinely fresh, reachable inbox. Muse tried two Gmail plus-addresses and both failed:

- `memesnew286+sec10-20261205@gmail.com` — GoTrue signup, 2026-12-05 18:36:56 EET → `500 email_taken` (code 23505).
- `aassddffgghhjjkkll004096+sec10-20261205@gmail.com` — GoTrue signup, 2026-12-05 18:37:24 EET → `500 email_taken` (code 23505).

GoTrue canonicalises Gmail plus-addresses to the base mailbox, and both base mailboxes are already registered in the project (reviewers resolved: a signup on Dec 5 11:53 UTC, unconfirmed, never signed in; and `aassddffgghhjjkkll004096@gmail.com`, confirmed Dec 4). **No user was created by either call, so there is nothing to delete.** A third plus-address of an existing mailbox would fail the same way; a genuinely new mailbox is required.

**Admin panel: NOT opened.** The admin panel was not opened for the panel match, and it is not waiting on anyone: it needs AAL2/TOTP (Ahmed's), which is not available to the reviewers or to Muse. The pack's evidence for FIX-01 is the raw audit rows 249/250 (see `06`) plus two merchant-app screenshots (order page; payment status "paid") — the screenshots are pending receipt from the reviewers and are not yet in the pack.

## (b) The production before/after — not runnable: it needs a production DB session only Ahmed has

**Why.** Proving the gate on real production means running the probe against the live database twice — once on the current production code (BEFORE: a forged direct session must record the forged id) and once after 0144 is applied (AFTER: the same attempt must record null). Both halves need a direct production DB session, which only Ahmed holds. Muse has no production DB access, and the Supabase dashboard sign-in for this item was stopped (the dashboard facts arrived via the reviewers instead). **The BEFORE half was executed on production by the reviewers (see `06-fix01-fix02-prod-evidence.log`):** direct session `session_user=postgres`, forged claim `11111111-1111-4111-8111-111111111111`, order `dded5981-87eb-47ac-aa3b-6d07c98311c5` ("Clean Buyer"), `order.edited` written with actor = the forged id, all in one rolled-back transaction. **The AFTER half was also executed on production by the reviewers (see `06`):** 0144 applied with Ahmed's explicit approval (2026-12-05 20:28 EET); same forged claim, one rolled-back transaction — literal message `FIX02AFTER session_user=postgres auth_uid=11111111-1111-4111-8111-111111111111 trusted_actor=NULL rows_after_update=0 last_actor=NULL` (`auth.uid()` still returns the forged id, `trusted_actor()` returns NULL, the UPDATE wrote no audit row, `order.deleted` written with actor NULL); afterwards highest id still 251, count 185, zero rows with the forged actor, the order as-is, order count 289. The production before/after pair is now complete. The production evidence in this pack is now the reviewers' literal logs (`06`, `07`) plus their read-only `audit_log` counts (180 rows, 77 with `actor_id`, 103 without), not only code reading. This pack says so explicitly; it does not claim otherwise anywhere.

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

## (c) Applying 0144 to production — DONE with Ahmed's explicit approval (2026-12-05 20:28 EET)

0144 was applied to production with Ahmed's explicit approval. Literal record in `06-fix01-fix02-prod-evidence.log`: the committed file `supabase/migrations/0144_trusted_actor_all_audit_writers.sql` (md5 `5f578cfbb194fa209e1dc8c95ffc93a6`, 479 lines, verified byte-identical to the pack file), wrapped in `begin; ... commit;`, run in the SQL editor on the production database; Supabase showed a "destructive operations" warning (because of the REVOKE lines) and Run query was confirmed; result: Success. No rows returned. Post-application verification (read-only) is in `06`: `trusted_actor()` exists with ACL `{postgres=X/postgres}` only, all 16 writers call it, `schema_migrations` has a 0144 row, `audit_order_change`'s fingerprint changed, and the migration itself wrote nothing (audit_log 185 rows, highest id 251, 289 orders). The production before/after in (b) above is now complete.

## (d) FIX-03 — settle the actor-less rows (DONE on production by the reviewers, read-only)

The read-only queries in `supabase/tests/security-10-fix03-prod-queries.sql` were run by the reviewers on the production database. The literal results are in `07-fix03-prod-evidence.log`:

- id 215 `auth.signin` 2026-12-03T15:38:29.929968Z, `actor_id` NULL — details contain `outcome=failed` and `identity_hash`, null by design.
- id 241 `order.deleted` 2026-12-05T12:15:57.724085Z, `actor_id` NULL — details `{total:0, seller:664a1137-dae7-4b37-ba98-c60b85dde6bf, status:new}`.
- ids 162/163/164 `order.deleted`, all 2026-12-02T21:02:07.418188Z, `actor_id` NULL — details `{total:60.00, seller:891f7391-…, status:confirmed}` — one group/cascade delete.

Conclusion: 0144 does NOT fix these rows, because a deletion from service_role or cascade has no authenticated session, so `trusted_actor()` returns null too. These rows stay a constraint by design + a register row (security row 30), not item-10 work. Nothing is left for Ahmed to run here.
