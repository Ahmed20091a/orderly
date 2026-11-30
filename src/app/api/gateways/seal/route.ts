import { isGatewayId, splitFields } from "@/lib/gateways/catalog";
import { seal, sealingAvailable } from "@/lib/gateways/seal";
import { supabaseServer } from "@/lib/supabase/server";
import { json, limited, readBody, sameOrigin } from "../guard";

export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "طلب غير مسموح" }, 403);
  const {
    data: { user },
  } = await (await supabaseServer()).auth.getUser();
  if (!user) return json({ error: "يجب تسجيل الدخول" }, 401);
  if (await limited(req, "seal", 20)) return json({ error: "محاولات كتير، استنى شوية" }, 429);
  if (!sealingAvailable()) return json({ error: "تخزين المفاتيح غير مفعّل على الخادم" }, 503);
  const body = await readBody(req);
  if (!body || !isGatewayId(body.gateway) || !body.fields || typeof body.fields !== "object") return json({ error: "بيانات غير صالحة" }, 400);
  const split = splitFields(body.gateway, body.fields as Record<string, unknown>);
  if (!split.ok) return json({ error: split.error }, 400);
  const sealed = seal(body.gateway, split.secret);
  if (!sealed) return json({ error: "تعذر حفظ المفاتيح" }, 500);
  return json({ sealed, fields: split.pub });
}
