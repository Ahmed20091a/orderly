# Orderly release manifest

One table that maps each state to its commit, database changes, deployments and evidence. Updated 2026-12-02 23:14 EET.
No secrets here.

Scope after v10.1.41: this manifest stops at v10.1.41 (2026-12-02 23:14 EET). From 2026-12-03 the
per-release pack was replaced by docs/RUNNING-RECORD.md, on the owner's rule of 2026-12-03 14:41 EET
recorded at the top of that file (keep every change in one collected package, not one-off items).
RUNNING-RECORD.md is therefore authoritative after v10.1.41; its first versioned entry is v10.1.51.
v10.1.42 to v10.1.50 exist only as commits in git history (the version bumps in src/lib/version.ts) and
have no entry in either document, so their deployments and database changes are not recorded here.
The code at the tip is v10.1.54 (src/lib/version.ts).

| Release | Full commit | Vercel deployment | Cloudflare Worker |
|---|---|---|---|
| v10.1.41 (prod now, 23:11 EET) | 4320012b9abd00587ba527cc07509a9b98ff9cf4 | orderly-rxp5wsl38-ahmed-eid4.vercel.app | not rebuilt (mirror still v10.1.39); DB migration 0116 applied to prod |
| v10.1.40 (rollback target, 22:57 EET) | c481a155ee244d16385fd4affa5e2ea4dde2a78c | orderly-817x5ptml-ahmed-eid4.vercel.app | not rebuilt yet (mirror still v10.1.39) |
| v10.1.39 | 756b9579e504cab40d3b46b9d03d58c6dd3ccafc | orderly-d1eczsx1h-ahmed-eid4.vercel.app | b9e57de1-17f3-4843-ab4a-46a070df4898 |
| v10.1.38 | ff604a3 | orderly-2tkeyet8s-ahmed-eid4.vercel.app | n/a |

| State | Commit | Where it runs | Database changes | Rollback | Evidence |
|---|---|---|---|---|---|
| v10.1.39 (LIVE since 2026-12-02 22:20 EET) | 756b957 and later docs-only commits | https://orderly-eg.vercel.app, deployment orderly-d1eczsx1h-ahmed-eid4.vercel.app. Mirror: Worker version b9e57de1-17f3-4843-ab4a-46a070df4898 | none new (up to 0115) | `npx vercel alias set orderly-2tkeyet8s-ahmed-eid4.vercel.app orderly-eg.vercel.app` (v10.1.38, ff604a3) | addendum A7 |
| v10.1.38 (previous live, 21:01 to 22:20 EET) | ff604a3 on main | https://orderly-eg.vercel.app, deployment orderly-2tkeyet8s-ahmed-eid4.vercel.app (Vercel API: production, READY, created 2026-12-02 19:01:40 UTC). Mirror: https://orderly-mirror.ahmedahmed2009ar.workers.dev, Worker version 43e6b9ec-4b9d-4077-8a03-0a6ee96eb6d5 (same source, deployment only) | 0115 (search_path of audit_order_change, applied to staging and prod, compatible with old and new code) | `npx vercel alias set orderly-j2evu0519-ahmed-eid4.vercel.app orderly-eg.vercel.app` (v10.1.37, 36fbaa3) | addenda A1-A6, CI exchange-checks green on ff604a3 (run 46949445977) |
| v10.1.37 (previous live, 19:59 to 21:01 EET) | 36fbaa3 on main (docs-only commits after it do not change the build) | https://orderly-eg.vercel.app, deployment orderly-j2evu0519-ahmed-eid4.vercel.app (Vercel API: production, READY, created 2026-12-02 17:58:51 UTC) | none new (still up to 0114) | `npx vercel alias set orderly-eycamn49k-ahmed-eid4.vercel.app orderly-eg.vercel.app` (v10.1.36, 43ba88c) | addenda A1-A5 |
| v10.1.36 (previous live, 19:50 to 19:59 EET) | 43ba88c | deployment orderly-eycamn49k-ahmed-eid4.vercel.app | up to 0114 | `npx vercel alias set orderly-pmpwd6ph4-ahmed-eid4.vercel.app orderly-eg.vercel.app` (v10.1.35, 0e46df2) | addenda A1-A4 |
| v10.1.35 (previous live) | 0e46df2 | deployment orderly-pmpwd6ph4-ahmed-eid4.vercel.app | up to 0113 | `npx vercel alias set orderly-2ui6q5l5e-ahmed-eid4.vercel.app orderly-eg.vercel.app` (v10.1.34) | review pack v10.1.35 FULL |
| Cloudflare mirror (fallback only) | same as live | https://orderly-mirror.ahmedahmed2009ar.workers.dev, Worker version 6962c861-c473-4f94-955f-4b4d57d89ae0 | shared prod DB | previous Worker version 93f8a8f6-dd05-43b3-b26d-60bcdbfacc9f | A1, A2 |

## Deploy limit note
The Vercel free limit is a rolling 24 hour window, not a fixed reset time. It allowed a new deployment at 19:46 EET without any workaround. The production SMTP_PASS fix took effect with the 19:50 production deploy.

## Database migration 0114 (applied to PROD DB 2026-12-02 19:30, amended 19:39)
- Adds trigger `orders_audit_change`, extends the audit sanitizer by `order.edited` and `order.deleted`.
- 19:39 amendment: an edit is logged only when a signed-in actor exists (the system's own total calculation at order creation no longer writes a row).
- Compatible with live v10.1.35 in both directions (additive, same audit_log table).

## Live UI-level audit test (2026-12-02 19:38-19:40, mirror on the prod DB, throwaway merchant)
- Edit through the merchant edit page (name and phone): row `order.edited` with fields [customer_name, customer_phone], actor present, no values copied.
- Delete through the signed-in user's session (the same call deleteOrderAction makes): row `order.deleted` with status and total, actor present.
- Creating an order from the storefront wrote no audit row after the 19:39 amendment.
- Throwaway merchant, orders, products and these test audit rows were removed afterwards (audit maintenance setting, 4 rows). Prod counts afterwards: 0 orders, 9 sellers, 0 throwaway users, 0 order audit rows.

## Shopify cursor (answer to review round 35, B2)
- The pull already uses a composite cursor: orders created at or after the saved time AND id above the saved id, sorted by id (migration 0045, `advance_platform_pull_cursor`, code in src/lib/platforms/shopify-pull.ts and pull-sync.ts).
- Tests in src/tests/shopify-pull.test.ts (13 pass): same-second inclusive, id sort and id-above query, and "a burst of 500 orders in one single second is taken 200 at a time across runs without loss".
- Real store test: see section "Real Shopify dev store test" below.

## Backup (answer to review round 35, B1)
- The "no identity matched" line is the deliberate wrong-key negative test, explained in section B1 of the v10.1.35 pack.
- Not proven: a fresh decrypt of the newest artifact with the real owner key (only the owner holds the key; the builder deleted its temporary copy after the earlier proof).

## Real Shopify dev store test (2026-12-02 20:16, prod, throwaway merchant, removed afterwards)
- Connected the real dev store orderly-test-4hsdlotb.myshopify.com through the live connection screen. The connect probe reached the real Shopify GraphQL API and the token was stored sealed.
- The store has 2 orders, none with a buyer phone or shipping address. The stored token has only read_orders and read_all_orders (no read_customers).
- Pull with the saved time set back to 2020: status "auth" and the screen said the store rejected the key and to reconnect. 0 orders were imported, as designed (orders without buyer phone are never half-imported).
- Not proven: a full import of an order with buyer data. That needs a token with read_customers on that store, which only the store owner can issue.
- Throwaway merchant, its pull and connection rows removed. Prod counts afterwards: 9 sellers, 11 auth users, 0 pull rows.

## Release evidence added after v10.1.37 (2026-12-02 20:00 to 20:25 EET)
- npm audit (full and production-only) on the v10.1.37 tree: 0 vulnerabilities.
- Live JS bundle (28 static files from 9 pages of orderly-eg.vercel.app): no secret values (all vault secret files compared by value), only the public anon key (decoded role anon, project wtbsaufjnfgscoczeksm). One client chunk holds the env variable NAME "SUPABASE_SERVICE_ROLE_KEY" inside a config check message, no value.
- Raw cookie capture on prod (throwaway merchant): sb-...-auth-token and orderly_role are both set with Secure; HttpOnly; SameSite=lax. document.cookie in the page returns an empty string.
- Redirects: every redirect target is a fixed path or the configured site address plus a fixed path. No next= or url= parameter is read anywhere.
- Outbound requests from the server: Supabase, the visitor mail, Shopify (host must match name.myshopify.com, redirect: error), and fixed payment provider hosts.
- Paymob: a callback is accepted only when its is_live flag matches the saved gateway mode, and the integration id must match (14 tests pass).
- Admin TOTP (staging, throwaway admin with a real authenticator factor): password then /admin/mfa; a wrong code is refused; /admin stays closed; the right code opens the panel. Cookies HttpOnly and Secure.
- Backup: the newest real artifact (run 46913907398, 15:24 UTC) has a valid age header, checksum OK, and the 33-table check file. Not decrypted: only the owner holds the key.

## v10.1.38 changes (2026-12-02 21:00 EET)
- Contact page: email card, WhatsApp card only when the support WhatsApp setting exists, a card that opens the help chat, no promised hours or reply times.
- Privacy and terms: visitor notice, cookies and local storage, providers, backups kept about 30 days, refunds are a record only, account closure, changes to the terms.
- Customer login line. Merchant return to the asked dashboard page (plain /dashboard paths only; tests cover attack strings; staging login test on phone and PC).
- /admin: noindex header already served, TOTP on; path rename declined (obscurity, risk of lockout).
- CI fix: migration 0115. Round-12 check 'every SECURITY DEFINER function pins search_path with pg_temp last' failed for audit_order_change since 0114.

## v10.1.39 changes
- /.well-known/security.txt (contact: the Orderly mailbox). The bot guard now lets that one path through.
- Shopify connection screen says the import is experimental and buyer data needs read_customers.
- Audit log and backup wording say best-effort and no guarantee of full restore.
- Process: docs/OPENCODE-WORKFLOW.md and a guard workflow for opencode/** branches.
- Incident note: while creating a throwaway test user on prod, the whole public.rate_limits table was cleared (662 rows). Only temporary counters, no user data.
