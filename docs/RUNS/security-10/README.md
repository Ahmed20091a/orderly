# Security item 10 — evidence pack

**Item:** Security 10, «اختبار هوية الفاعل الحي على البروكشن (ChatGPT شرط 1)»
**Status:** OPEN.
**Score recorded here:** 95/100, agreed by Instinct + ChatGPT (2026-12-05 20:47 EET, reported by Ahmed). Up from 57/100: FIX-02 complete (before/after on production) and FIX-03 complete (the actor-less rows settled); FIX-01 18/20 — missing the DB row match with the admin panel + a screenshot from it (needs Ahmed's AAL2, not available to the reviewers); FIX-04 was 4/7 at scoring time for the missing corrected commit + CI — both are now verified on the ground (corrected commit `254465f0` on main, head_sha `254465f02723d4b1c4ba374ad164df36094e55a5`, run 47556237425 success). **The item stays OPEN and NOT APPROVED; the only remaining element for 100 is the admin-panel match (needs Ahmed's AAL2).** CI on commit `c605afb1` was verified by the reviewers directly from GitHub: all three success (secrets, tests, PostgreSQL security and regression). No score is given in this pack by Muse: the 95/100 is the reviewers' agreed score, and the next score comes from Instinct + ChatGPT. Nothing in this pack claims the item is closed.
**Work clone:** `~/workspace/orderly-security-10`, from origin/main at HEAD `37356ae`. Main has since moved on (latest seen: `57e5a3bb`); the publish re-fetches the register fresh.
**Production build at probe time:** commit `7917cf4` (deployment `orderly-b8t6ngd8j-ahmed-eid4.vercel.app`, checked 2026-12-05 18:34–18:36 EET).

## Required corrections before 100 (FIX-01 – FIX-04)

Agreed by Instinct + ChatGPT (2026-12-05 19:59 EET). These four, and nothing else — no side additions.

| Fix | What | Status now |
|---|---|---|
| FIX-01 | Prove actor identity on production: full demo-merchant path (account, email confirmation, sign-in, normal app write, extract audit row, match actor_id with the real user, match with the admin panel) + raw evidence + panel screenshot. | DONE — by the reviewers on production (see `06-fix01-fix02-prod-evidence.log` for the literal numbers). Demo merchant `omarhamdy20473@gmail.com`, uid `0d3996a5-b2df-427e-b3cc-1ecdcb7f4e52`, email confirmed 18:07Z; order `b8973027-983c-48e6-870e-806fa765e840`; audit rows 249 (`order.edited`, actor = merchant, 18:12:27Z) and 250 (`order.payment_transition` unpaid→paid, actor = merchant, 18:12:56Z). Account/store/order deleted afterwards (0/0/0); rows 249/250 left as evidence. Caveat: the demo seller row was activated with direct SQL (new sellers are created pending and the DB refuses order creation with `seller_pending` until admin AAL2 activation, not available to the reviewers); every other step was from the app UI. Admin panel: NOT opened — it needs AAL2/TOTP (Ahmed's), not available to the reviewers; the pack's evidence is raw audit rows 249/250 (see `06`) plus two merchant-app screenshots (order page; payment status "paid") — the screenshots are pending receipt from the reviewers and are not yet in the pack (see FIX-04). **FIX-01: 18/20 — missing the DB row match with the admin panel + a screenshot from it (needs AAL2, Ahmed's, not available); 100 is not possible before this.** The last gap inside the panel match — the panel shows an empty actor line when the account is deleted — is fixed by migration 0145 (same signature/columns, actor `coalesce(s.email, u.email, 'actor · ' || left(a.actor_id::text, 8))`, proven 8/8 locally; applied to production 2026-12-05 21:28 EET and verified live by the reviewers — the display gap is closed on the ground). |
| FIX-02 | Forgery-prevention test on the production DB: prove real session_user, real current_user, auth.uid() result, and that a forged claim from a non-authenticator session is not trusted as identity. | BEFORE — DONE by the reviewers on production (see `06`): direct session `session_user=postgres`, forged claim `11111111-1111-4111-8111-111111111111`, modified real order `dded5981-87eb-47ac-aa3b-6d07c98311c5` (customer "Clean Buyer", seller `e45e6402-bf5e-4680-b66d-ca46bc6391d9`), wrote `order.edited` with actor = forged id; literal method: a DO block modifies the order, reads the last audit row, then raises an exception to roll back the whole transaction (message `FIX02BEFORE3 session_user=postgres auth_uid=11111111-1111-4111-8111-111111111111 audit_actor=11111111-1111-4111-8111-111111111111`); the order is still "Clean Buyer", zero audit rows with the forged actor, highest log id 251. AFTER — DONE by the reviewers on production (see `06`): 0144 applied with Ahmed's explicit approval (2026-12-05 20:28 EET; file md5 `5f578cfbb194fa209e1dc8c95ffc93a6`, 479 lines, verified byte-identical to the pack file); same forged claim, one rolled-back transaction — literal message `FIX02AFTER session_user=postgres auth_uid=11111111-1111-4111-8111-111111111111 trusted_actor=NULL rows_after_update=0 last_actor=NULL` (`auth.uid()` still returns the forged id, `trusted_actor()` returns NULL, the UPDATE wrote no audit row, `order.deleted` written with actor NULL); afterwards highest id still 251, count 185, zero rows with the forged actor, the order as-is, order count 289. Post-application verification (read-only, in `06`): `trusted_actor()` exists with ACL `{postgres=X/postgres}` only, all 16 writers call it, `schema_migrations` has a 0144 row, `audit_order_change`'s fingerprint changed, and the migration itself wrote nothing. Ready command in `supabase/tests/security-10-forgery-prod.sql`, validated locally in both phases (see `05-fix02-local-dryrun.log`: the dry run caught two bugs in the file as first written — top-level `PERFORM` invalid outside PL/pgSQL, and no `max()` aggregate for uuid — both fixed locally before publishing; 'after' exit 0 with B1 no row, B2/B3 actor null; 'before' exit 0 with B1/B2/B3 actor = forged id). The local result (`02`) is NOT production proof and is never presented as such. |
| FIX-03 | Settle the rows: order.deleted ids 241 (2026-12-05 12:15 UTC) + 162/163/164 (Dec 2), and auth.signin Dec 3 17:38 — extract from the DB matching id, time, actor_id; document each. | DONE — by the reviewers on production, read-only (see `07-fix03-prod-evidence.log` for the literal rows). id 215 `auth.signin` 2026-12-03T15:38:29.929968Z actor NULL (details contain `outcome=failed` and `identity_hash` — null by design); id 241 `order.deleted` 2026-12-05T12:15:57.724085Z actor NULL {total:0, seller:664a1137-dae7-4b37-ba98-c60b85dde6bf, status:new}; ids 162/163/164 `order.deleted` all 2026-12-02T21:02:07.418188Z actor NULL {total:60.00, seller:891f7391-…, status:confirmed} — one group/cascade delete. Conclusion: 0144 does NOT fix these rows (a deletion from service_role or cascade has no authenticated session, so `trusted_actor()` returns null too) — constraint by design + register row 30, not item-10 work. |
| FIX-04 | Document the final result: published pack with commit SHA, raw evidence, test results, status of each test, CI links, live screenshots. | **4/7 at scoring time; the gap is now verified on the ground.** The corrected commit is `254465f0` on main (head_sha `254465f02723d4b1c4ba374ad164df36094e55a5`), and CI on it is green — run 47556237425 success (secrets + tests + PostgreSQL security + regression), verified by head_sha (links below). Admin panel explicitly NOT opened (needs AAL2/TOTP, Ahmed's — not available); the pack's evidence is raw audit rows 249/250 (`06`) plus two merchant-app screenshots (order page; payment status "paid") — the screenshots are pending receipt from the reviewers and are not yet in the pack. The production test results are complete (FIX-01/02/03 done on production); the only remaining element for 100 is the admin-panel match. |

### CI links (commit `c605afb1`)

Overall: 4/4 checks passed, success (read from the commit page + checks tab, 2026-12-05 20:01 EET, no sign-in). The reviewers verified the three exchange-checks jobs directly from GitHub.

- Workflow run (exchange-checks on push): https://github.com/Ahmed20091a/orderly/actions/runs/47549987675
- exchange-checks / secrets (push) — Successful, 7s: https://github.com/Ahmed20091a/orderly/actions/runs/47549987675/job/145767228172
- exchange-checks / tests (push) — Successful, 30s: https://github.com/Ahmed20091a/orderly/actions/runs/47549987675/job/145767228134
- exchange-checks / PostgreSQL security and regression tests (push) — Successful, 1m 53s (1 warning shown under Annotations; content not read): https://github.com/Ahmed20091a/orderly/actions/runs/47549987675/job/145767227928
- Vercel Deployment — Successful ("Deployment has completed"): https://vercel.com/ahmed-eid4/orderly-eg/6Wj2WoY3zxuHYkRFkjHRppDZtxNg
- Commit page: https://github.com/Ahmed20091a/orderly/commit/c605afb10c9d4b3096771cf2bf7bd193fe02611e
- Checks tab: https://github.com/Ahmed20091a/orderly/commit/c605afb10c9d4b3096771cf2bf7bd193fe02611e/checks

### CI links (corrected commit `254465f0` — head_sha verified)

Overall: run 47556237425, completed, success (checked via the GitHub API: `head_sha` is `254465f02723d4b1c4ba374ad164df36094e55a5`, branch main; all three jobs success).

- Workflow run (exchange-checks on push): https://github.com/Ahmed20091a/orderly/actions/runs/47556237425
- exchange-checks / secrets (push) — Successful: https://github.com/Ahmed20091a/orderly/actions/runs/47556237425/job/145786995331
- exchange-checks / tests (push) — Successful: https://github.com/Ahmed20091a/orderly/actions/runs/47556237425/job/145786995411
- exchange-checks / PostgreSQL security and regression tests (push) — Successful: https://github.com/Ahmed20091a/orderly/actions/runs/47556237425/job/145786995203
- Commit page: https://github.com/Ahmed20091a/orderly/commit/254465f02723d4b1c4ba374ad164df36094e55a5

## Files in this folder

| File | Contents |
|---|---|
| `01-merchant-live-probe.log` | Live production probe: build identity, two GoTrue signup attempts (both `500 email_taken`, no user created). |
| `02-forgery-before-after.log` | Before/after forgery probe on the local embedded DB: forged direct session vs gateway control, literal outputs. Includes the AFTER re-run against the final 0144 (actor-only sign-in fix). |
| `03-local-checks.log` | Local verification: `npm ci`, typecheck, targeted + full vitest, affected DB checks, full `test:db` (round 1 and round 2), `check-secrets --all`. |
| `04-NOT-RUNNABLE.md` | What is not runnable on production, what the reviewers already ran, why, and the exact steps for Ahmed where still pending. |
| `05-fix02-local-dryrun.log` | Local dry runs of the FIX-02/FIX-03 production files (NOT production evidence): FIX-03 works (exit 0); FIX-02 as first written failed twice locally (top-level `PERFORM` invalid, then no `max()` for uuid) — both fixed, final re-run exit 0 in both phases (after: B1 no row, B2/B3 actor null; before: B1/B2/B3 actor = forged id). |
| `06-fix01-fix02-prod-evidence.log` | FIX-01 + FIX-02 (before) production evidence, reported by the reviewers, recorded literally. NOT re-run by Muse. |
| `07-fix03-prod-evidence.log` | FIX-03 production evidence (the actor-less rows), reported by the reviewers, recorded literally. NOT re-run by Muse. |
| `README.md` | This file. |

## The fix: migration 0144 (file only, NOT applied to production)

`supabase/migrations/0144_trusted_actor_all_audit_writers.sql` adds one shared helper and gates every audit writer with it:

```sql
select case when session_user = 'authenticator' then auth.uid() else null end
```

`session_user` cannot be changed by a plain session (`SET SESSION AUTHORIZATION` needs superuser), unlike the `request.jwt.claim.*` settings a direct session can set itself. A forged claim now yields an unattributed row (actor null) instead of a row naming someone else; the audit row itself is still written, so nothing goes unlogged — except `order.edited`, where the existing 0116 guard skips the row when the actor is null (exactly as a claim-less direct edit already did).

- Migration **0125 is untouched**. 0144 only re-creates function bodies; no schema change, no change to `audit_log_sanitize`, no RLS change, no grant change except the revoke/grant lines restated from each function's defining migration. Rollback: re-apply the previous bodies (defining migrations are named per function in the file).
- `public.trusted_actor()` is owner-only (no grants at all). It must stay grantless, or the acl-audit `REVIEWED` list fails. It is only ever read inside `SECURITY DEFINER` audit writers.
- `supabase/migrations/0130_schema_migrations.sql` gains the `0144` row (the repo's own convention: 0131–0143 all did this; `migrations-register.test.ts` requires it).
- **0144 was applied to production on 2026-12-05 20:28 EET with Ahmed's explicit approval** (SQL editor, `begin; ... commit;`, result Success. No rows returned; literal record in `06-fix01-fix02-prod-evidence.log`). Number note: 0144 is the next number in this tree (latest 0143), but a payments-6 migration also holds 0144 in another uncommitted work copy — whoever lands second renumbers (this file, its schema_migrations row, and the 0130 backfill row).

## The fix: migration 0145 (file only, NOT applied to production)

The last gap inside FIX-01: the admin panel does not show the actor when the account is deleted.

Diagnosis (verified in the code and the production DB, 2026-12-05):
- `/admin/audit` prints `actorEmail`, and the value comes from the RPC `admin_audit_log` (0004), which does `left join public.sellers s on s.id = a.actor_id` and returns `s.email`. When the account is deleted there is no row in `sellers` (`sellers.id` references `auth.users(id) on delete cascade`), so the RPC returns null and the page prints an empty line.
- The audit writers (0144) write `actor_id` only and never write `actor_email`; the column is forced to NULL on every insert by `audit_log_sanitize`.
- `public.audit_log` has no read policy for `authenticated` (0001:304, 331) and reading is forbidden on it, so a UI-only fix is impossible: the only way the UI can see the actor is the RPC.

`supabase/migrations/0145_admin_audit_log_deleted_actor.sql` redefines `public.admin_audit_log` with the same signature and the same columns; the only changes are the actor expression and one left join:

```sql
coalesce(s.email, u.email, 'actor · ' || left(a.actor_id::text, 8))
-- left join auth.users u on u.id = a.actor_id
```

Branches, in order: seller row exists → the seller email (unchanged); seller row gone but the `auth.users` row still exists → the user email; neither exists → `'actor · '` + the first 8 characters of the id (the same first-8 convention the audit page already uses for `targetId`). If `actor_id` itself is null (the actor-less rows) the result stays null, as now. `audit_log.actor_id` has no foreign key, so deleting the account leaves the audit row. The required example on production: actor `88d433ff-e6fa-490e-a5cb-28137df4569c` → `'actor · 88d433ff'` (first 8; `right()` would give `56a5cb28`, which is not what was asked for).

- No UI change; no grant change (`CREATE OR REPLACE` keeps the existing grants: execute to `authenticated`, revoked from `public` and `anon`); no RLS change; `assert_admin_aal2()` stays the first statement; the limit is unchanged. The function is `SECURITY DEFINER`, so reading `auth.users` needs no new grant.
- Test: `scripts/admin-audit-deleted-actor-check.mjs` (wired into `test:db` as `test:admin-audit-actor`) proves all three branches plus the null case on a live embedded DB — 8/8 locally: seller exists → seller email; seller deleted, user exists → user email; both deleted → `'actor · 66666666'` (the first 8 of the id), row still returned, other columns unchanged; actor-less row → null; limit respected. Static invariants in `src/tests/admin-audit-log-0145.test.ts` (5/5): same signature/columns, AAL2 first, limit unchanged, no grant/revoke lines, only `admin_audit_log` defined, own `schema_migrations` row.
- **Applied to production on 2026-12-05 21:28 EET** (SQL editor, `begin; ... commit;` in one transaction, SQL pasted not retyped, middle dot verified intact before running; result `Success. No rows returned`, 0 rows; CI green on the commit — run 47559109690 success). Post-application verification by the reviewers: the live function body has the fallback, the label, and the `auth.users` join; `assert_admin_aal2()` still first; body 450 chars (was 340); live read `APPLIED0145 rows=188 id256=actor · 88d433ff id257=actor · 88d433ff`; `schema_migrations` has 0142/0143/0144/0145, 145 rows total; `audit_log` still 188 rows; grants unchanged (authenticated can execute, anon cannot); `is_admin` still the old 79-char body with no gateway — nothing else was applied with it. The FIX-01 display gap is closed on the ground. The item stays open at 95/100 until the reviewers' final agreed score.

## Inventory — every audit writer, by name

**Gated by 0144 (16 writers):** the settings trigger plus 15 functions.

| # | Writer | From | Action(s) |
|---|---|---|---|
| 1 | `platform_settings_direct_audit` (trigger) | 0125 | `settings.updated` |
| 2 | `audit_order_change` | 0116 | `order.deleted`, `order.edited` |
| 3 | `orders_paid_cancel_audit` | 0084 | `order.paid_cancelled` |
| 4 | `orders_payment_transition_audit` | 0107 | `order.payment_transition` |
| 5 | `admin_verify_email_code` | 0040 | `admin.signed_in` (email_code) |
| 6 | `admin_record_totp_signin` | 0142 | `admin.signed_in` (totp) |
| 7 | `admin_set_seller_status` | 0135 | `seller.status_changed` |
| 8 | `admin_set_seller_plan` | 0105 | `seller_plan.activated` |
| 9 | `admin_revoke_seller_plan` | 0105 | `seller_plan.revoked` |
| 10 | `admin_review_payment_exception` | 0081 | `payment.exception_reviewed` |
| 11 | `help_admin_reply` | 0085 | `help.admin_reply` |
| 12 | `help_admin_note` | 0069 | `help.admin_note` |
| 13 | `help_admin_set_status` | 0069 | `help.ticket_status` |
| 14 | `help_admin_delete` | 0060 | `help_ticket.deleted` |
| 15 | `help_admin_end` | 0106 | `help_ticket.deleted` |
| 16 | `seller_mark_refund_state` | 0110 | `order.refund_state` |

**Left alone — no-actor writers (7), must not be touched:** `audit_auth_signin` (0119), `audit_google_rotation_failed` (0077), `audit_log_purge` (0004), `claim_first_admin` (0004), `admin_create_replacement` (0087), `help_staff_reply` (0085), `help_sweep` (0104). These write audit rows with no actor by design (failed sign-ins, rotation failures, purge, first-admin claim, staff replies, sweeps); gating them would invent attribution where none exists.

**Actor-only in the two sign-in writers (5, 6):** the gate applies to `actor_id` only. `target_id` stays `auth.uid()::text` — it names the SUBJECT of the event (the admin signing in). The first draft gated the target too; the local `test:db` run caught it (see "Bugs found by the runs" below).

## The four practices — pattern/source → exact implementation here

Ahmed's addition (2026-12-05): apply the strongest known practices for actor identity, audit attribution, least privilege and session separation as done in mature systems, implemented with Orderly's own tools (TypeScript, Next.js server actions, Supabase Postgres + RLS). No new dependency, no pasted foreign pattern.

1. **Actor identity — attribute from the gateway-established authenticated session, never from caller-supplied values.** Cf. the 0125 comment and `docs/INCIDENT-LOG.md`: the actor recorded must be the identity the trusted authentication layer established for the session, never a value the caller can set. Implemented here: `public.trusted_actor()` in `supabase/migrations/0144_trusted_actor_all_audit_writers.sql:54` — `auth.uid()` is read only when `session_user = 'authenticator'` (the PostgREST login role, whose claims come from a verified JWT); any other session gets null, even if it set `request.jwt.claim.sub` itself.
2. **Audit attribution — one writer, append-only log, fail-closed.** Cf. NIST AU-2/AU-9 (audit events, protection of audit information). Implemented here: the 0124 trigger is the single writer for `settings.updated`; `audit_log_sanitize` nulls `actor_email` on every row and rejects malformed rows (a null admin target fails it); `prevent_audit_mutation` makes the log append-only (DELETE only when `orderly.audit_maintenance='on'` and the caller is the table owner); the 0116 guard in `audit_order_change` skips `order.edited` when the actor is null rather than writing an unattributed edit row. 0144 changes none of these mechanisms — it only changes which value lands in the actor position.
3. **Least privilege — deny by default, owner-only helper.** Cf. NIST AC-6. Implemented here: `audit_log` has no policy for anon/authenticated (service_role only: INSERT+SELECT); direct table writes to `platform_settings` are revoked for anon/authenticated and the only app write path is the `admin_update_settings` RPC gated by `assert_admin_aal2()` (admin + TOTP AAL2); `trusted_actor()` carries no grants to anon, authenticated or service_role, so no API role can call it to launder an identity.
4. **Session separation — the gateway login is the only session that can attribute.** The PostgREST login role (`authenticator`) is distinct from direct SQL sessions, owner sessions and migration sessions. Implemented here: the gate reads `session_user`, which a plain session cannot change (`SET SESSION AUTHORIZATION` needs superuser). Owner, psql, migration and `SET ROLE` sessions stay unattributed, exactly as 0125 already did for `settings.updated`.

**Attribution fix only, NOT authorization.** 0144 does NOT stop a direct session from calling an admin RPC or writing an audit row: `assert_admin_aal2()` / `is_admin()` still read claim-derived values, so a direct session with forged claims can still CALL admin RPCs, and a table-owner session can still insert `audit_log` rows directly. Fixing authorization is a separate item (board row, see below); this pack claims nothing about it.

## Evidence

### 01 — merchant live probe (production, read-only except two failed signups)

`01-merchant-live-probe.log`. Live build `7917cf4`. Two GoTrue signup attempts, both `500 email_taken` (code 23505): `memesnew286+sec10-20261205@gmail.com` (18:36:56 EET) and `aassddffgghhjjkkll004096+sec10-20261205@gmail.com` (18:37:24 EET). GoTrue canonicalises Gmail plus-addresses to the base mailbox and both bases are already registered (reviewers resolved: a signup on Dec 5 11:53 UTC, unconfirmed, never signed in; and `aassddffgghhjjkkll004096@gmail.com`, confirmed Dec 4). **No user was created by either call.** The demo-merchant part was therefore not runnable by Muse — superseded by FIX-01 below: the reviewers ran the demo-merchant path themselves with a new email.

### 06 — FIX-01 + FIX-02 (before) on production (reviewers, literal)

`06-fix01-fix02-prod-evidence.log`. Reported by Instinct + ChatGPT (2026-12-05 20:17 EET), recorded literally, NOT re-run by Muse.

FIX-01 (done): demo merchant `omarhamdy20473@gmail.com`, auth uid `0d3996a5-b2df-427e-b3cc-1ecdcb7f4e52`, email confirmed 18:07Z. Created order `b8973027-983c-48e6-870e-806fa765e840` from the store panel, then changed payment_status unpaid → paid from the UI. Raw audit rows: 249 `order.edited` actor_id=`0d3996a5-b2df-427e-b3cc-1ecdcb7f4e52` details={fields:[total], seller:`0d3996a5-…`} 18:12:27Z; 250 `order.payment_transition` actor_id=`0d3996a5-b2df-427e-b3cc-1ecdcb7f4e52` details={from_payment:unpaid, to_payment:paid} 18:12:56Z. A normal merchant write is recorded with the merchant's own id, not null. Cleanup done by the reviewers: account, store and order deleted afterwards (0 users, 0 sellers, 0 orders); rows 249/250 left in `audit_log` as evidence. Caveat: the demo seller row was activated with direct SQL (new sellers are created pending; the DB refuses order creation with error `seller_pending` until admin AAL2 activation, not available to the reviewers); every other step was from the app UI itself.

FIX-02 before (done): direct session `session_user=postgres`; after `SET request.jwt.claims sub=11111111-1111-4111-8111-111111111111`, modified real order `dded5981-87eb-47ac-aa3b-6d07c98311c5` (customer "Clean Buyer", seller `e45e6402-bf5e-4680-b66d-ca46bc6391d9`) and wrote an `order.edited` row with actor_id = the same forged id; literal method: a DO block modifies the order, reads the last audit row, then raises an exception to roll back the whole transaction (message `FIX02BEFORE3 session_user=postgres auth_uid=11111111-1111-4111-8111-111111111111 audit_actor=11111111-1111-4111-8111-111111111111`); the order is still "Clean Buyer", zero rows in `audit_log` with the forged actor, highest id in the log is 251. (The forged-actor row was observed inside the transaction and rolled back with it, so no row with the forged actor persists.)

FIX-02 after: DONE — 0144 applied to production with Ahmed's explicit approval (2026-12-05 20:28 EET; file md5 `5f578cfbb194fa209e1dc8c95ffc93a6`, 479 lines, verified byte-identical to the pack file; `begin; ... commit;` in the SQL editor; Supabase "destructive operations" warning confirmed; result Success. No rows returned). Post-application verification (read-only): `trusted_actor()` exists with ACL `{postgres=X/postgres}` only (authenticated and anon denied execute), all 16 writers call it, `schema_migrations` has a 0144 row, `audit_order_change`'s fingerprint changed from `09a09987290cdc810479aa6afa87db06` to `52d6aa68ad4c2c8d2c34fed62d24c364`, and the migration itself wrote nothing (audit_log 185 rows, highest id 251, 289 orders, order `dded5981` still "Clean Buyer"). After-probe, literal message: `FIX02AFTER session_user=postgres auth_uid=11111111-1111-4111-8111-111111111111 trusted_actor=NULL rows_after_update=0 last_actor=NULL` — `auth.uid()` still returns the forged id, `trusted_actor()` returns NULL, the UPDATE wrote no audit row (`order.edited` skipped), `order.deleted` written with actor NULL; afterwards highest id still 251, count 185, zero rows with the forged actor, the order as-is, order count 289. The production before/after pair is now complete.

### 07 — FIX-03 on production (reviewers, literal)

`07-fix03-prod-evidence.log`. Reported by Instinct + ChatGPT (2026-12-05), recorded literally, NOT re-run by Muse. Read-only production queries.

id 215 `auth.signin` 2026-12-03T15:38:29.929968Z actor NULL (details contain `outcome=failed` and `identity_hash` — null by design); id 241 `order.deleted` 2026-12-05T12:15:57.724085Z actor NULL {total:0, seller:`664a1137-dae7-4b37-ba98-c60b85dde6bf`, status:new}; ids 162/163/164 `order.deleted` all 2026-12-02T21:02:07.418188Z actor NULL {total:60.00, seller:`891f7391-…`, status:confirmed} — one group/cascade delete. Conclusion: 0144 does NOT fix these rows (a deletion from service_role or cascade has no authenticated session, so `trusted_actor()` returns null too) — constraint by design + register row 30, not item-10 work.

Caveat 2 (new register row, not item-10 work): saving store settings writes ZERO rows in `audit_log` — discovered during FIX-01. Audit-coverage gap for store settings (different from platform settings covered by 0125); added to the problems board as security row 29.

### 02 — before/after forgery probe (local embedded DB, PG 19)

`02-forgery-before-after.log`. Forged merchant id `11111111-1111-4111-8111-111111111111`; direct session `session_user=postgres` with `auth.uid()` set to the forged id; gateway control `session_user=authenticator`. New probe: `scripts/security-10-forgery-check.mjs` (npm script `test:security-10-forgery`; script line only, not wired into `test:db` or CI).

| Case | BEFORE (0144 stashed) | AFTER (0144 applied) |
|---|---|---|
| B1 forged direct edit | `order.edited` actor **= forged id** | **no `order.edited` row** (actor null → 0116 guard skips) |
| B2 forged direct delete | `order.deleted` actor **= forged id** | `order.deleted` actor **null** |
| B3 forged direct payment transition | `order.payment_transition` actor **= forged id** | `order.payment_transition` actor **null** |
| G gateway control (merchant edits own order) | `order.edited` actor **= merchant id** | `order.edited` actor **= merchant id** |

Both runs exit 0, 4/4. The BEFORE run is the literal proof the forgery works on current code. The AFTER run is re-run against the final 0144 (actor-only sign-in fix) and appended to the same log.

### 03 — local checks

`03-local-checks.log`. Round 1 (2026-12-05 19:07–19:11 EET): `npm ci` exit 0; `npx tsc --noEmit` exit 0; targeted vitest (trusted-actor-migration, pull-migration-0120, order-audit-migration, migrations-register) exit 0, 4 files / 29 tests (new test 9/9); full `npm test` exit 1, 571/572 — the one failure is a `code-mail.test.ts` timeout flake (5000 ms, no assertion failed), 31/31 alone; settings-audit 12/12; refund-records 52/52; `test:db` stopped at `test:migration-order` 9/13 FAIL (the target-gating bug, fixed below).

Round 2 (2026-12-05 19:13–19:40 EET, after the two fixes below): targeted vitest exit 0, 4 files / 29 tests; full `npm test` exit 1, 571/572 — the same code-mail timeout flake, 31/31 alone, unrelated to 0144; typecheck exit 0; settings-audit exit 0 (12/12); refund-records exit 0 (52/52); admin-totp-signin exit 0 (10/10 — round-1 failure fixed by the SELECT grant); round10 exit 0 (round-1 failure fixed); paid-cancel exit 1 (the pre-existing seed crash, unchanged — see below); **full `test:db` exit 0 — all 30 suites green**, including `migration-order` 13/13 (round 1: 9/13 FAIL), `finality` 85/85, `admin-mfa` 70/70. The first round-2 `test:db` attempt stopped at `test:privacy` on `EACCES` (the work tree was mode 660/770 and pgtest could not read it — local-environment only, CI checkouts are owner-readable); fixed with `chmod -R a+rX` on the tree excluding `.git` / `node_modules` / `.tmp` (content unchanged), verified pgtest could read, re-ran from the start. The forgery probe AFTER re-run against the final 0144 (appended to `02`) is exit 0, 4/4. Final `check-secrets --all` exit 0, clean on 9590 files.

## Bugs found by the runs — fixed in the pack (not in production)

1. **Target gating broke admin sign-in (0144 first draft).** The draft gated `target_id` too in `admin_verify_email_code` and `admin_record_totp_signin`. On a non-gateway session `trusted_actor()` is null, so `target_id` was null and `audit_log_sanitize` rejected the row (an admin target must match the uuid pattern); the insert raised, the whole verify RPC errored and sign-in itself failed — `test:db` stopped at `test:migration-order` 9/13 FAIL (`audit_target_rejected` + 3 cascading failures). Fix: gate the ACTOR only; `target_id` stays `auth.uid()::text` (actor = attribution, target = subject). In production (PostgREST, `session_user=authenticator`) nothing changes. The vitest test was updated to assert actor-only gating.
2. **`actAs` needs SELECT on `auth.sessions`, not just INSERT.** `scripts/admin-totp-signin-check.mjs` and `scripts/round10-check.mjs` failed with `42501 permission denied for table sessions`: `actAs` inserts with `ON CONFLICT (id) DO NOTHING`, and PostgreSQL requires SELECT for `ON CONFLICT`. Fix: `grant select on auth.sessions to authenticator` added to both scripts. 0144 / `trusted_actor()` not implicated.

## Known pre-existing failures — NOT fixed inside item 10 (board candidates)

Proven identical before and after 0144, so they are not regressions. Per Ahmed's scope rule (2026-12-05 19:08 EET) they are not fixed inside this item; they go to the problems board as new rows at publish time.

1. **`paid-cancel-check.mjs`: `order_total_locked_by_refund` seed failure.** `mk(IDS.A, 'refunded')` crashes because the order is created with `payment_status='refunded'`, which fires the 0110 refund lock. The script's 13 passing checks include the paid→cancelled actor assertion naming merchant A via the authenticator session. Not in CI, not in `test:db`.
2. **Latent `22P02` crash: unguarded `current_setting('request.jwt.claims', true)::jsonb` cast** in `0001:90`, `0084:20`, `0107:8`, `0108:30` and 0144's verbatim copies. After a local `set_config` + commit, `request.jwt.claims` stays as `''` on the connection, and the next order update on that connection crashes with `invalid input syntax for type json`. The forgery probe works around it in the probe file only (resets claims to `'{}'` after each forged transaction). 0144 faithfully reproduces the pre-existing lines; fixing the cast is a separate item.

## The `order.deleted` constraint — documented, not "fixed"

Reviewers' read-only production evidence (settled by FIX-03, see `07-fix03-prod-evidence.log`): `order.deleted` row **241** (2026-12-05T12:15:57.724085Z, merchant `664a1137-dae7-4b37-ba98-c60b85dde6bf`'s own store, total 0, status new) and **162/163/164** (all 2026-12-02T21:02:07.418188Z, total 60.00, seller `891f7391-…`, status confirmed — one group/cascade delete) all have empty `actor_id`; `auth.signin` row **215** (2026-12-03T15:38:29.929968Z) has empty `actor_id` too (details contain `outcome=failed` and `identity_hash` — null by design). That is correct by design and is NOT fixed by 0144: a service_role session is not a user session, and cascade deletions have no user actor. Inventing an actor for those rows would be fabrication. The actor matrix 0144 establishes:

| Path | Actor |
|---|---|
| Gateway merchant delete (own order, via PostgREST) | merchant id (unchanged) |
| Direct session + forged claim, delete | null after gate (was forged id before) |
| service_role / cascade delete | null (unchanged, correct by design) |

## Cleanup

No production account was created by Muse: the two signup attempts in `01` both failed with `email_taken` and created nothing, so there is nothing to delete. The Dec 5 11:53 UTC unconfirmed signup the reviewers found is pre-existing, not Muse's. Nothing was created, edited or deleted in the Supabase dashboard (the dashboard sign-in was declined by Ahmed at 18:50 EET; his approval arrived at 18:51 EET but the dashboard was no longer needed — the facts had arrived via the reviewers — and the task was stopped).

## Known downstream effects

- Function-audit docs count `157 → 158` functions once 0144 is applied (`trusted_actor()` is new). Register item 11's "157" text goes stale — **item 11 is NOT edited here**.
- `.tmp/` in the work clone is untracked scratch for the pgtest DB runs (embedded-postgres data dirs + `TMPDIR`) and must NOT be committed or published. `check-secrets --all`: round 1 clean on 8116 files; round 2 — the `.tmp/node-compile-cache` false positive recurred and was cleared (scratch only, not a deliverable), and the run then flagged the literal credential-URL form in the first draft of `04-NOT-RUNNABLE.md` (placeholder password, but the scanner flags the form) — the URL form was removed and the file now describes the connection without scheme/password; final run exit 0, clean on 9590 files.
- The check scripts were updated to run actor assertions under a gateway (`authenticator`) session, following the `scripts/settings-audit-check.mjs` pattern. Insertions only; no assertion was weakened. `paid-cancel` and `round10` have no npm script and are in neither CI nor `test:db`; `test:security-10-forgery` is in neither either — wiring it in is a decision for later, not done here.

## What is not runnable

See `04-NOT-RUNNABLE.md`: (a) the demo-merchant part was DONE on production by the reviewers (the admin panel was NOT opened — it needs AAL2/TOTP, Ahmed's, not available); (b) the production before/after is now COMPLETE — both halves executed on production by the reviewers (see `06`); the admin half of the settings probe (needs the admin account with TOTP) is still unrun. The production evidence in this pack is the reviewers' literal logs (`06`, `07`) plus their read-only `audit_log` counts, not only code reading. This pack says so explicitly. Migration 0145 (admin_audit_log deleted-account fallback) was applied to production on 2026-12-05 21:28 EET and verified live by the reviewers (see the 0145 section); the display gap is closed on the ground. The item stays open at 95/100 until the reviewers' final agreed score.
