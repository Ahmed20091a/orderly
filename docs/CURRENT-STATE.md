PACK: Orderly consolidated current state | PROD: https://orderly-eg.vercel.app v10.1.41 | COMMIT: 4320012b9abd00587ba527cc07509a9b98ff9cf4 | DATE: 2026-12-02 23:14 EET | ROUND: 40

One de-duplicated state document. Detail and evidence per release: docs/RELEASE-MANIFEST.md and addenda A1-A6.

## What runs
- Prod: https://orderly-eg.vercel.app, v10.1.38, source ff604a3, deployment orderly-2tkeyet8s-ahmed-eid4.vercel.app. Rollback: alias to orderly-j2evu0519-ahmed-eid4.vercel.app (v10.1.37).
- Fallback mirror on Cloudflare (same source, same prod database, noindex): https://orderly-mirror.ahmedahmed2009ar.workers.dev. Unused unless the main host fails. Free-tier CPU limits are unmeasured.
- Staging: separate Supabase project and Vercel alias, behind Vercel login (SSO), used for tests only.
- Database: Supabase, migrations up to 0115. Mail: Brevo (free cap 300 a day, owner alert at 250 and 290).
- Backups: encrypted daily, 30-day retention, weekly self-test. Only the owner holds the key; a real restore was not run.  Recovery steps: docs/RECOVERY.md.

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
- Real backup restore not done. Audit trigger on order edit and delete now fails closed (migration 0116, round 40): a failed audit write aborts the order change. No independent third-party verification.

## Open owner items (none block customers)
Uptime monitor account, custom mail domain (declined, no spend), revoke two Google app passwords (needs the owner's phone), security.txt (on hold), a Shopify token with read_customers.
