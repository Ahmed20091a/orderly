import { sanitizeClientError } from "@/lib/client-error";
import { json, limited, readBody, sameOrigin } from "../gateways/guard";

export const runtime = "nodejs";

// Receives a short report when a page breaks in a visitor's browser. It stores nothing: the line goes to the
// server log only, with no cookies, account or user agent attached.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "طلب غير مسموح" }, 403);
  if (await limited(req, "client-error", 5)) return json({ error: "كتير" }, 429);
  const report = sanitizeClientError(await readBody(req));
  if (!report) return json({ error: "بيانات غير صالحة" }, 400);
  console.error("client-error", JSON.stringify(report));
  return json({ ok: true });
}
