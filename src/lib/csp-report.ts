/**
 * CSP violation report parsing. Browsers send two shapes:
 *   report-to (Reporting API): an array of { type, url, body: { "violated-directive", "blocked-uri", "disposition", ... } }
 *   report-uri (legacy):       { "csp-report": { "violated-directive", "blocked-uri", "document-uri", "disposition", ... } }
 * Anything else, and any field that is not a string, is dropped. Values are
 * truncated here and again in record_csp_report inside the database.
 */

export type CspReportRow = {
  directive: string;
  blockedUri: string;
  documentUrl: string;
  disposition: string;
};

const DIRECTIVE = /^[a-z0-9-]{1,120}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

function one(body: unknown, documentUrl: string): CspReportRow | null {
  if (!isObj(body)) return null;
  const directive = text(body["violated-directive"] ?? body["effective-directive"], 120);
  if (!DIRECTIVE.test(directive)) return null;
  return {
    directive,
    blockedUri: text(body["blocked-uri"], 500),
    documentUrl: documentUrl || text(body["document-uri"], 500),
    disposition: text(body.disposition, 20),
  };
}

export function parseCspReports(payload: unknown): CspReportRow[] {
  const rows: CspReportRow[] = [];
  if (Array.isArray(payload)) {
    // Reporting API: one envelope per violation, up to a sane bound per request.
    for (const entry of payload.slice(0, 10)) {
      if (!isObj(entry)) continue;
      const row = one(entry.body, text(entry.url, 500));
      if (row) rows.push(row);
    }
    return rows;
  }
  if (isObj(payload) && isObj(payload["csp-report"])) {
    const row = one(payload["csp-report"], "");
    if (row) rows.push(row);
  }
  return rows;
}
