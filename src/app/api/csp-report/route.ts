import { NextResponse } from "next/server";
import { parseCspReports } from "@/lib/csp-report";
import { clientIdentity } from "@/lib/client-ip";
import { enforceClientLimit, hashIdentity } from "@/lib/rate-limit";
import { serviceRpc } from "@/lib/supabase/server";
import { logServerError } from "@/lib/server-log";

export const runtime = "nodejs";

const quiet = (status = 204) => new NextResponse(null, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Browsers POST Content-Security-Policy violation reports here (the report-to
 * and report-uri directives point at this route). Unauthenticated telemetry,
 * like the visit beacon: same-origin is not required because report delivery
 * does not always carry an Origin header, so the middleware guard names this
 * route exempt. Instead it is body-capped, per-client rate limited, parsed to
 * an allowlist of fields, and validated again inside the database. Failures
 * never answer loudly: always 204.
 */
export async function POST(req: Request) {
  let text: string;
  try {
    text = await req.text();
  } catch {
    return quiet();
  }
  if (text.length > 8000) return quiet();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return quiet();
  }
  const rows = parseCspReports(payload);
  if (!rows.length) return quiet();

  if (!(await enforceClientLimit("csp-report", 20, 60_000)).ok) return quiet();
  const identity = hashIdentity(clientIdentity((name) => req.headers.get(name)).identity);

  for (const row of rows.slice(0, 5)) {
    try {
      await serviceRpc("record_csp_report", {
        p_directive: row.directive,
        p_blocked_uri: row.blockedUri,
        p_document_url: row.documentUrl,
        p_disposition: row.disposition,
        p_identity_hash: identity,
      });
    } catch (e) {
      logServerError("csp-report", e);
    }
  }
  return quiet();
}
