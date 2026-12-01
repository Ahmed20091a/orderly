import { serviceRpc, supabaseServer } from "@/lib/supabase/server";
import { cleanHelpBody, cleanHelpName, cleanHelpPhone, isHelpTopic } from "@/lib/help";
import { notifyOwnerHelpTicket } from "@/lib/owner-notify";
import { notifyAdmins } from "@/lib/push";
import { json, limited, readBody, sameOrigin } from "../gateways/guard";

export const runtime = "nodejs";

/** Opens a help ticket. Works signed in or signed out; a signed-in caller is attached to the ticket server-side. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "طلب غير مسموح" }, 403);
  if (await limited(req, "help-open", 3, 10 * 60_000)) return json({ error: "محاولات كتير، استنى شوية وجرب تاني" }, 429);

  const body = await readBody(req);
  if (!body) return json({ error: "بيانات غير صالحة" }, 400);

  const name = cleanHelpName(body.name);
  const phone = cleanHelpPhone(body.phone);
  const topic = isHelpTopic(body.topic) ? body.topic : null;
  const message = cleanHelpBody(body.message);
  if (!name) return json({ error: "اكتب اسمك (حرفين على الأقل)" }, 400);
  if (!phone) return json({ error: "اكتب رقم تليفون صحيح" }, 400);
  if (!topic) return json({ error: "اختار نوع المشكلة" }, 400);
  if (!message || message.length < 2) return json({ error: "اكتب رسالتك (حرفين على الأقل)" }, 400);

  // A signed-in merchant gets the ticket attached to the account; visitors stay anonymous.
  const session = await (await supabaseServer()).auth.getUser();
  const userId = session.data.user?.id ?? null;

  const { data, error } = await serviceRpc("help_open_ticket", {
    p_name: name,
    p_phone: phone,
    p_topic: topic,
    p_body: message,
    p_user: userId,
    p_seller: null,
  });
  if (error || !data || typeof data !== "object") return json({ error: "تعذر فتح التذكرة، جرب تاني" }, 503);

  const ticket = data as { ticket_id?: string; claim?: string };
  if (!ticket.ticket_id || !ticket.claim) return json({ error: "تعذر فتح التذكرة، جرب تاني" }, 503);

  // Best effort: the ticket is saved either way. No name, phone or message text in any log line.
  try { await notifyOwnerHelpTicket(topic, message);
  } catch { /* best effort: the action itself already succeeded */ }

  // Web push to admin devices: no PII beyond the visitor name in the payload.
  try { await notifyAdmins("تذكرة دعم جديدة", `تذكرة جديدة من ${name}`);
  } catch { /* best effort: the action itself already succeeded */ }

  return json({ ok: true, id: ticket.ticket_id, claim: ticket.claim });
}
