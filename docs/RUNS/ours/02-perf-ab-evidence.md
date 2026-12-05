# Orderly performance evidence — 2026-12-05

Captures taken by the Orderly task agent on production. Times are UTC unless stated; local time is EET (UTC+2).

## Which build each capture ran against

Vercel project `orderly-eg` (`prj_Hs8P99p83XZNTJIv7ECS1qtNUmik`). Production alias `orderly-eg.vercel.app` follows the newest production deployment; the alias assignment time is from the deployment API (`aliasAssignedAt`).

| commit | deployment | created | alias assigned (UTC) | contains |
|---|---|---|---|---|
| bd62e553 (Muse) | dpl_6bxTxoUg5ndwUwsNj7q79EjEnq4M | 13:21:20 | 13:22:43 | before round 2 |
| 0b805d08 (round 2: session_bundle + dashboardBundleAction) | dpl_3AC4TyLavb136XbfNcFozZSgAiWN | 13:24:31 | 13:25:42 | round 2 |
| 1b77a1c9 (round 2 + ACL list fix) | dpl_3sTvvEvj8bfmmnnPb7UhsqcYEg74 | 13:27:31 | 13:28:47 | round 2, no prefetch fix |
| e0886a85 (how-it-works + demo + prefetch fix) | dpl_5MwL4tQ3hyej4433ztTYpVRZP4X6 | 13:43:51 | 13:45:02 | round 2 + prefetch fix |
| 36088505 (Muse, item 13 close) | dpl_6KoDiQPTw1AUqJcDfHLC27qrt8RL | 14:05:43 | 14:07:08 | same + register edits |
| 96de6d22 (comment only) | dpl_44Jjy4qvYEE7hzZgzWv2q2hyBWHM | 14:22:19 | 14:23:27 | same |

## Capture 1 — round 2 (session_bundle + dashboardBundleAction)

Measured on a real signed-in merchant session against production.

- Before: commit `bd62e553`, deployment dpl_6bxTxoUg5ndwUwsNj7q79EjEnq4M (the only production build before `0b805d0` went live at 13:25:42Z).
- After: commit `0b805d08`, deployment dpl_3AC4TyLavb136XbfNcFozZSgAiWN.

| metric | before (bd62e553) | after (0b805d08) |
|---|---|---|
| last data fetch settles | 3479ms / 3484ms | 2387ms / 2646ms |
| document TTFB | 717–764ms | 608–674ms |

## Capture 2 — sidebar prefetch A/B (same viewport, same merchant, same lease)

This is the capture that matters for the prefetch change, and it replaces an earlier pair of captures that were invalid: the first of those ran at 13:46:36Z, after `e0886a8` had already been aliased to production at 13:45:02Z, so it measured a build that already contained the change, at a different viewport (1920x993).

Valid A/B, viewport 1280x720 (browser default for this lease), identical method: full document navigation, `wait-until load`, 8 second settle, then `performance.getEntriesByType("resource")` filtered on `_rsc`.

Pre-fix build: `1b77a1c9`, deployment dpl_3sTvvEvj8bfmmnnPb7UhsqcYEg74, served directly at `orderly-jic748ymn-ahmed-eid4.vercel.app`, captured 16:14Z.

```
{"docTTFB":44,"host":"orderly-jic748ymn-ahmed-eid4.vercel.app","loadMs":985,"page":"/dashboard/orders","routes":["/","/dashboard","/dashboard/products","/dashboard/store","/dashboard/offers","/dashboard/setup","/dashboard/connections","/dashboard/gateways","/dashboard/leads","/dashboard/profit","/dashboard/settings","/dashboard/orders/new"],"rscRequests":12,"totalRequests":41,"viewport":[1280,720]}
{"docTTFB":67,"host":"orderly-jic748ymn-ahmed-eid4.vercel.app","loadMs":1018,"page":"/dashboard/products","routes":["/","/dashboard","/dashboard/orders","/dashboard/store","/dashboard/offers","/dashboard/setup","/dashboard/connections","/dashboard/gateways","/dashboard/leads","/dashboard/profit","/dashboard/settings"],"rscRequests":11,"totalRequests":41,"viewport":[1280,720]}
{"docTTFB":48,"host":"orderly-jic748ymn-ahmed-eid4.vercel.app","loadMs":694,"page":"/dashboard/setup","routes":["/","/dashboard","/dashboard/orders","/dashboard/products","/dashboard/store","/dashboard/offers","/dashboard/connections","/dashboard/gateways","/dashboard/leads","/dashboard/profit","/dashboard/settings"],"rscRequests":11,"totalRequests":41,"viewport":[1280,720]}
```

Post-fix build: production alias, captured 16:15–16:16Z.

```
{"docTTFB":47,"host":"orderly-eg.vercel.app","loadMs":751,"page":"/dashboard/orders","routes":["/","/dashboard/store","/dashboard/orders/new"],"rscRequests":3,"totalRequests":32,"viewport":[1280,720]}
{"docTTFB":47,"host":"orderly-eg.vercel.app","loadMs":965,"page":"/dashboard/products","routes":["/","/dashboard/store"],"rscRequests":2,"totalRequests":32,"viewport":[1280,720]}
{"docTTFB":55,"host":"orderly-eg.vercel.app","loadMs":788,"page":"/dashboard/setup","routes":["/","/dashboard/store"],"rscRequests":2,"totalRequests":32,"viewport":[1280,720]}
```

| page | prefetch requests before | after | total requests before | after |
|---|---|---|---|---|
| /dashboard/orders | 12 | 3 | 41 | 32 |
| /dashboard/products | 11 | 2 | 41 | 32 |
| /dashboard/setup | 11 | 2 | 41 | 32 |

The 2–3 that remain come from the logo (`/`), the header store icon (`/dashboard/store`) and the new-order button (`/dashboard/orders/new`), which were left prefetching on purpose.

## Merchant used

Throwaway merchant created through the Supabase signup endpoint for the measurement, then deleted (seller row and auth user both 0 rows afterwards). No real merchant account was used, and no store data was created or changed.

## Method notes

- Counts are resource-timing entries for the page's own document, so they include every `_rsc` request the Next router issued after load, not only those visible in a devtools waterfall.
- `docTTFB` = `responseStart - requestStart` for the document itself.
- `loadMs` = `loadEventEnd - navigationStart`; it is noisy across runs and is not used as a claim.
