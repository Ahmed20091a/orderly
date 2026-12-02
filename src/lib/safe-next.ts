/** A return path is only honoured when it points at a public store page or the store list. */
export function safeNext(search: string): string | null {
  const value = new URLSearchParams(search).get("next");
  if (!value) return null;
  return /^\/(s\/[a-z0-9-]{3,40}|stores)$/.test(value) ? value : null;
}

const DASH = /^\/dashboard(\/[A-Za-z0-9_-]{1,64}){0,3}$/;

/** A merchant is sent back only to a plain dashboard path on this site: no host, no query, no hash. */
export function safeDashboardNext(search: string): string | null {
  const value = new URLSearchParams(search).get("next");
  return value && DASH.test(value) ? value : null;
}

/** The sign-in address that remembers which dashboard page was asked for. */
export function loginWithReturn(pathname: string): string {
  return DASH.test(pathname) && pathname !== "/dashboard" ? `/login?next=${encodeURIComponent(pathname)}` : "/login";
}
