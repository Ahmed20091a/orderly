/**
 * Content-Security-Policy builder (used by middleware, tested in unit tests).
 *
 * connect-src allows blob: so the 3D viewer can read its own embedded textures. Nothing external.
 * Production: no 'unsafe-inline' and no 'unsafe-eval' anywhere.
 *   script-src  nonce + 'strict-dynamic'
 *   style-src   'self' + the per-request nonce (covers <style> elements)
 *   style-src-attr 'none'  no style="" attributes. The app renders none: progress
 *               bars use the Meter component (class based), animation delays use
 *               classes. CSSOM changes from scripts (el.style.x = ...) are not
 *               blocked by CSP, so Next.js runtime behaviour is unaffected.
 * Development keeps 'unsafe-inline' for styles and 'unsafe-eval' for scripts,
 * because the dev server needs both for hot reload. That is dev only.
 */
export function buildCsp(nonce: string, isDev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    isDev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'nonce-${nonce}'`,
    isDev ? "style-src-attr 'unsafe-inline'" : "style-src-attr 'none'",
    "img-src 'self' data: blob: https://www.codehype.ai https://www.scrolllaunch.com",
    "font-src 'self' data:",
    "connect-src 'self' blob: https://*.supabase.co wss://*.supabase.co",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // Violation reports: report-to (modern) + report-uri (legacy fallback), same-origin collector.
    "report-to csp",
    "report-uri /api/csp-report",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}
