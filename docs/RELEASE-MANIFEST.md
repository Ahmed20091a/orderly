# Orderly release manifest

One table that maps each state to its commit, database changes, deployments and evidence. Updated 2026-12-02 19:45 EET.
No secrets here.

| State | Commit | Where it runs | Database changes | Rollback | Evidence |
|---|---|---|---|---|---|
| v10.1.35 (LIVE) | 0e46df2 on main | https://orderly-eg.vercel.app, deployment orderly-pmpwd6ph4-ahmed-eid4.vercel.app, published 2026-12-02 18:06 EET | up to 0113 | `npx vercel alias set orderly-2ui6q5l5e-ahmed-eid4.vercel.app orderly-eg.vercel.app` (v10.1.34) | review pack v10.1.35 FULL |
| v10.1.36 (pending) | 8968210 and later on branch pending-after-vercel-reset | Cloudflare mirror only (https://orderly-mirror.ahmedahmed2009ar.workers.dev), Worker version 6962c861-c473-4f94-955f-4b4d57d89ae0 | 0114 (applied to PROD and staging DB) | mirror: previous Worker version 93f8a8f6-dd05-43b3-b26d-60bcdbfacc9f; DB: `drop trigger orders_audit_change on public.orders;` | addenda A1, A2, A3 |

## Not yet live on Vercel
- v10.1.36 contents: /api/health, privacy deletion paragraph, order audit tests. Waits for the Vercel free deploy limit reset (about 2026-12-03 07:30 EET). No spending, no workaround.
- Production SMTP_PASS in the Vercel env was replaced with the working key; it only takes effect on the next Vercel deployment.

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
- Not tested against a real Shopify store (no store connected).

## Backup (answer to review round 35, B1)
- The "no identity matched" line is the deliberate wrong-key negative test, explained in section B1 of the v10.1.35 pack.
- Not proven: a fresh decrypt of the newest artifact with the real owner key (only the owner holds the key; the builder deleted its temporary copy after the earlier proof).
