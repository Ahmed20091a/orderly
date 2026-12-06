import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SESSION_COOKIE_OPTIONS } from "@/lib/supabase/cookie-options";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/config";
import { buildCsp } from "@/lib/csp";
import { apiMutationAllowed, originMatchesHost } from "@/lib/api-guard";
import { isProbePath, isScannerUa } from "@/lib/bot-guard";

/**
 * Nonce based Content-Security-Policy (see src/lib/csp.ts). Next.js reads the
 * nonce from this header and stamps it on its own script tags. Production has no
 * 'unsafe-inline' for scripts or styles and no 'unsafe-eval'.
 */
export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // Defensive scanner guard: known offensive UAs get a bare 403, classic probe paths a 404
  // (we do not confirm anything exists). Blocklists only — real users and crawlers pass.
  if (isScannerUa(request.headers.get("user-agent"))) {
    return new NextResponse(null, { status: 403 });
  }
  if (isProbePath(path)) {
    return new NextResponse(null, { status: 404 });
  }
  if (path === "/account" || path === "/account/") {
    return NextResponse.redirect(new URL("/account/orders", request.url));
  }
  if (path === "/account/orders" && !request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) {
    return NextResponse.redirect(new URL("/account/login", request.url));
  }
  if (request.method === "POST" && request.headers.has("next-action")) {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    const site = request.headers.get("sec-fetch-site");
    if (!originMatchesHost(origin, host, request.nextUrl.protocol) || (site && site !== "same-origin")) {
      return new NextResponse(null, { status: 403 });
    }
  }
  // Session-based mutating API routes get the same rule; webhooks and cron are exempt inside the guard.
  if (request.nextUrl.pathname.startsWith("/api/") &&
      !apiMutationAllowed({
        method: request.method,
        path: request.nextUrl.pathname,
        origin: request.headers.get("origin"),
        host: request.headers.get("host"),
        site: request.headers.get("sec-fetch-site"),
        proto: request.nextUrl.protocol,
      })) {
    return new NextResponse(null, { status: 403 });
  }
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV !== "production";

  const csp = buildCsp(nonce, isDev);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);
  requestHeaders.set("content-security-policy", csp);

  // The session cookie is HttpOnly, so the browser cannot refresh it. Refresh it here: getSession only talks to Supabase
  // when the access token is about to expire. The new cookies reach this request's handlers and go out on the response.
  type Pending = { name: string; value: string; options?: Record<string, unknown> };
  let refreshed: Pending[] = [];
  if (SUPABASE_URL && request.cookies.getAll().some((c) => c.name.startsWith("sb-"))) {
    try {
      const sb = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        cookieOptions: SESSION_COOKIE_OPTIONS,
        cookies: {
          getAll: () => request.cookies.getAll(),
          setAll(list) {
            refreshed = list as Pending[];
          },
        },
      });
      await sb.auth.getSession();
    } catch {
      // never block a page because a refresh failed; the next action re-checks the session itself
    }
    if (refreshed.length) {
      const jar = new Map(request.cookies.getAll().map((c) => [c.name, c.value] as const));
      refreshed.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name)));
      requestHeaders.set("cookie", [...jar].map(([n, v]) => `${n}=${v}`).join("; "));
    }
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  refreshed.forEach(({ name, value, options }) => response.cookies.set(name, value, options as any));
  response.headers.set("content-security-policy", csp);
  response.headers.set("reporting-endpoints", 'csp="/api/csp-report"');
  response.headers.set("x-content-type-options", "nosniff");
  if (/^\/(admin|dashboard|track|account|api|auth|reset-password|confirm-email|problems-new)(\/|$)/.test(request.nextUrl.pathname)) {
    response.headers.set("x-robots-tag", "noindex, nofollow, noarchive");
  }
  // links that carry a secret in the address never go out in the Referer header
  const secretLink = /^\/(track|reset-password|confirm-email|auth)(\/|$)/.test(request.nextUrl.pathname);
  response.headers.set("referrer-policy", secretLink ? "no-referrer" : "strict-origin-when-cross-origin");
  response.headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
