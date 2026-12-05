# Orderly — live verification round 2, 2026-12-05

Second pass: things an auditor can prove from outside without an account, a paid service or the
owner's authenticator. Every line below is an observation, not a reading of the code. Read-only
requests against production; nothing was written, changed or configured.

## Confirmed live

**Rate limiting is keyed per client in production (not one shared bucket).**
`/api/help/config?probe=N` answered 200 for requests 1-60 and 429 from 61 onward (limit 60/min per
client), and `/api/client-error` answered 400 for 1-5 then 429 from 6 (limit 5/min). This matters:
if `TRUSTED_PROXY` were unset the code would collapse every visitor into one shared bucket at ten
times the limit, and a single attacker could lock everyone out of support and tracking. It is set
correctly. No shared-bucket denial of service.

**CSRF protection is live.** `POST /api/help` with `Origin: https://evil.example` returns 403.
The same request from the site's own origin returns 400 for a bad body, so the 403 is the origin
check and not a blanket rejection.

**Protected areas redirect instead of rendering.** No cookie: `/dashboard` -> 307 `/login`,
`/dashboard/orders` -> 307 `/login?next=%2Fdashboard%2Forders`, `/admin` -> 307 `/admin/login`,
`/account/orders` -> 307 `/account/login`.

**No source disclosure.** A production JS chunk loads (200) while its `.map` returns 403.

**Error bodies leak nothing.** `POST /api/pay/start` with broken JSON -> 400
`{"error":"بيانات غير صالحة"}`; a Paymob webhook with a bad seller id -> 400 `{}`; the gateway seal
route without a session -> 401. No stack traces, no database text, no internal paths.

**Standard exposure files are right.** `/.well-known/security.txt` -> 200 with a contact and an
expiry (2027-06-01); `robots.txt` disallows /admin, /dashboard, /track, /account, /api, /auth,
/reset-password, /confirm-email, /demo; an unknown `/api/*` path -> 404.

## Authorization (read of every server action)

Every server action file calls `auth.getUser()` before touching data. Every service-role RPC call
in an action passes the seller identity from the session (`p_seller: user.id`) and none takes a
seller id from the request; ordinary queries run on the RLS-scoped client. Admin RPCs re-check
`assert_admin_aal2()` inside the database, so a missing check in TypeScript cannot open the door.
The one place a seller id does come from input (`admin.ts`, `p_seller_id`) sits behind
`requireAdmin` plus the database's own AAL2 assertion.

## Anti-enumeration

Password reset does the same hash work when the email has no account and returns the identical
"wrong code" answer, so it cannot be used to test which emails exist. Sign-in returns one generic
message for bad credentials; the merchant/customer role messages appear only after the password is
verified.

## Public write paths

Storefront order submit carries a honeypot field, a per-client limit (5 per 10 min), a per-phone
limit (5 per hour) and a per-store limit (60 per hour), and computes delivery, discount and totals
server-side from the seller's own settings, never from the browser. The feedback box is limited to
5 per hour per client and strips control characters and angle brackets from every field.

## Still not verifiable from here

Admin panel end to end (needs a live TOTP code), real gateway callbacks (needs a real transaction),
and RLS behaviour against a second merchant's data (already covered by the earlier rounds'
evidence).

## Addendum — redirect, CORS, methods, host

- **No open redirect.** `/login?next=https://evil.example/x` renders the login page and the return
  path is filtered by `src/lib/safe-next.ts`, which only accepts `/s/<slug>`, `/stores`, or a plain
  `/dashboard...` path with no host, query or hash. `/auth/callback?next=…` ignores `next`
  entirely and lands on the canonical site.
- **No CORS exposure.** `GET /api/help/config` with `Origin: https://evil.example` returns no
  `access-control-*` headers, so no browser page on another origin can read API responses.
- **Methods are bounded.** PUT, DELETE and PATCH on `/api/help` return 405; only the declared
  method runs.
- **Host header is not trusted.** A request with `Host: evil.example` gets 404 from the edge, so
  nothing is redirected to a host the caller supplied.
