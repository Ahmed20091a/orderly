PACK: Orderly consolidated current state | PROD: https://orderly-eg.vercel.app | APP_VERSION: v10.1.54 (src/lib/version.ts) | MIGRATIONS: 0142 | DATE: 2026-12-05 EET

One de-duplicated state document. Detail and evidence per release: docs/RELEASE-MANIFEST.md and addenda A1-A6.

## What runs
- Prod: https://orderly-eg.vercel.app, APP_VERSION v10.1.54 (`src/lib/version.ts`). Which build answers: `curl -s https://orderly-eg.vercel.app/api/version` (it reported 285f237 on 2026-12-05 06:20 EET). Rollback: promote the previous good deployment in Vercel (Deployments > Promote to Production) or `vercel promote <deployment url>`.
- Fallback mirror on Cloudflare (same source, same prod database, noindex): https://orderly-mirror.ahmedahmed2009ar.workers.dev. Unused unless the main host fails. Free-tier CPU limits are unmeasured.
- Staging: separate Supabase project and Vercel alias, behind Vercel login (SSO), used for tests only.
- Database: Supabase, migrations up to 0142 (`ls supabase/migrations | wc -l`). Mail: Brevo (free cap 300 a day, owner alert at 250 and 290).
- Backups: encrypted pg_dump hourly (artifacts kept 7 days) and daily (kept 30 days), age-encrypted to the owner recipient. restore-drill runs weekly, selects the latest scheduled backup run (if that run did not complete successfully it fails instead of falling back to an older one) and restores that artifact into an isolated PostgreSQL 17 container, comparing schema, per-table counts and SHA-256 checksums; backup-selftest runs weekly with a throwaway key. Only the owner holds the key. A recovery into a new Supabase project has not been run. Steps: docs/RECOVERY.md.

## Security posture (what is proven, and where)
- Admin: one admin, TOTP required (proven on staging with a real factor; not on prod), noindex, no extra path hiding by choice.
- Cookies HttpOnly, Secure, SameSite=lax. No secret values in the public JS. npm audit: 0 vulnerabilities.
- Redirects: fixed paths, plus next= limited to store pages (customers) and plain /dashboard paths (merchants).
- Payments: Paymob callbacks must match gateway mode and integration id. Refund is a manual record only. No money is held by Orderly.
- Support: replies only from the owner's exact words; no auto-replies.

## Known limits (honest)
- Reset and code mails can land in spam (sender reputation); a hint is shown. Not solved.
- Prod mail-cap alert and forced-500 behaviour were proven on staging only.
- Shopify: connection proven on a real dev store; full order import with buyer data not proven (needs read_customers).
- Full recovery into a new Supabase project not run (the weekly drill proves the backup restores into an isolated PostgreSQL 17 container, not a production cutover). Audit trigger on order edit and delete now fails closed (migration 0116, round 40): a failed audit write aborts the order change. No independent third-party verification.

## Open owner items (none block customers)
Uptime monitor account, custom mail domain (declined, no spend), revoke two Google app passwords (needs the owner's phone), security.txt (on hold), a Shopify token with read_customers.
