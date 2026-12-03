const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
// Server-to-server callers with no browser headers: platform webhooks and the cron bearer.
// The CSP report collector is exempt too: browsers deliver violation reports without
// reliable Origin headers, and the route is body-capped, rate limited and DB-validated.
const EXEMPT = [/^\/api\/webhooks\//, /^\/api\/cron\//, /^\/api\/csp-report$/];

/** Origin must match the request's host AND scheme; anything unparsable is not a match. */
export function originMatchesHost(origin: string | null, host: string | null, proto: string): boolean {
  if (!origin || !host) return false;
  try {
    const o = new URL(origin);
    return o.host === host && o.protocol === proto;
  } catch {
    return false;
  }
}

/**
 * Session-based mutating /api handlers only serve the site's own pages: the Origin must match
 * (scheme and host), and a sec-fetch-site header, when sent, must say same-origin. A missing
 * sec-fetch-site is refused unless the Origin matches. Webhooks and cron are named exceptions:
 * they authenticate with signatures and secrets, not cookies.
 */
export function apiMutationAllowed(input: { method: string; path: string; origin: string | null; host: string | null; site: string | null; proto: string }): boolean {
  if (!MUTATING.has(input.method)) return true;
  if (EXEMPT.some((re) => re.test(input.path))) return true;
  if (!originMatchesHost(input.origin, input.host, input.proto)) return false;
  if (input.site && input.site !== "same-origin") return false;
  return true;
}
