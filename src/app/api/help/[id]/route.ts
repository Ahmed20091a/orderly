import { serviceRpc } from "@/lib/supabase/server";
import { cleanHelpBody, isClaim } from "@/lib/help";
import { notifyOwnerHelpMessage } from "@/lib/owner-notify";
import { notifyAdmins } from "@/lib/push";
import { json, limited, readBody, sameOrigin } from "../../gateways/guard";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Reads one ticket. The caller must present the claim secret it got when the ticket was opened. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // The claim travels in a header, never in the URL: request URLs end up in access logs.
  const claim = req.headers.get("x-help-claim") ?? "";
  if (!UUID.test(id) || !isClaim(claim)) return json({ error: "تذكرة غير معروفة" }, 404);
  if (await limited(req, "help-read", 60)) return json({ error: "محاولات كتير" }, 429);

  const { data, error } = await serviceRpc("help_ticket_thread", { p_ticket: id, p_claim: claim });
  if (error) return json({ error: "تعذر تحميل التذكرة" }, 503);
  if (!data) return json({ error: "تذكرة غير معروفة" }, 404);
  return json({ ok: true, ticket: data });
}

/** Adds a message from the merchant to their own ticket. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  // Same-origin only, like opening a ticket: a page on another site can never drive these writes.
  if (!sameOrigin(req)) return json({ error: "طلب غير مسموح" }, 403);
  const { id } = await params;
  const body = await readBody(req);
  const claim = body && typeof body.claim === "string" ? body.claim : "";
  if (!UUID.test(id) || !isClaim(claim)) return json({ error: "تذكرة غير معروفة" }, 404);

  // The visitor ends their own conversation: same closed state as an admin close.
  if (body && body.close === true) {
    if (await limited(req, "help-send", 20, 10 * 60_000)) return json({ error: "محاولات كتير، استنى شوية" }, 429);
    const { data, error } = await serviceRpc("help_close_ticket", { p_ticket: id, p_claim: claim });
    if (error) return json({ error: "تعذر قفل المحادثة" }, 503);
    if (!data) return json({ error: "تذكرة غير معروفة" }, 404);
    return json({ ok: true });
  }

  // The visitor deletes their own conversation for good, any status (messages included).
  if (body && body.delete === true) {
    if (await limited(req, "help-send", 20, 10 * 60_000)) return json({ error: "محاولات كتير، استنى شوية" }, 429);
    const { data, error } = await serviceRpc("help_visitor_delete", { p_ticket: id, p_claim: claim });
    if (error) return json({ error: "تعذر حذف المحادثة" }, 503);
    if (!data) return json({ error: "تذكرة غير معروفة" }, 404);
    return json({ ok: true });
  }

  const message = body ? cleanHelpBody(body.message) : null;
  if (!message) return json({ error: "اكتب رسالتك" }, 400);
  if (await limited(req, "help-send", 20, 10 * 60_000)) return json({ error: "محاولات كتير، استنى شوية" }, 429);

  const { data, error } = await serviceRpc("help_add_message", { p_ticket: id, p_claim: claim, p_body: message });
  if (error) return json({ error: "تعذر إرسال الرسالة" }, 503);
  if (!data) return json({ error: "تذكرة غير معروفة" }, 404);

  // Best effort: the message is saved either way. No message text in any log line.
  try { await notifyOwnerHelpMessage(message);
  } catch { /* best effort: the action itself already succeeded */ }

  // Web push to admin devices: no PII beyond the visitor name in the payload.
  const thread = await serviceRpc("help_ticket_thread", { p_ticket: id, p_claim: claim });
  const visitor = (thread.data as { name?: string } | null)?.name;
  try { await notifyAdmins("رسالة جديدة في الدعم", visitor ? `رسالة جديدة من ${visitor}` : "رسالة جديدة من زائر");
  } catch { /* best effort: the action itself already succeeded */ }

  return json({ ok: true });
}
