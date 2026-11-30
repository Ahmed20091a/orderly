import { isGatewayId, type GatewayMode } from "@/lib/gateways/catalog";
import { createPayment } from "@/lib/gateways/providers";
import { unseal } from "@/lib/gateways/seal";
import { GATEWAYS } from "@/lib/gateways/catalog";
import { json, limited, readBody, sameOrigin } from "../guard";

export const runtime = "nodejs";

const str = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v.trim() : "");

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "طلب غير مسموح" }, 403);
  if (await limited(req, "checkout", 10)) return json({ error: "محاولات كتير، استنى شوية" }, 429);
  const body = await readBody(req);
  if (!body || !isGatewayId(body.gateway)) return json({ error: "بيانات غير صالحة" }, 400);
  const gateway = body.gateway;
  const mode: GatewayMode = body.mode === "live" ? "live" : "test";
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount < 1 || amount > 500000) return json({ error: "المبلغ غير صالح" }, 400);
  const orderRef = str(body.orderRef, 64);
  const name = str(body.customerName, 80);
  const phone = str(body.customerPhone, 20);
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(orderRef) || name.length < 2 || !/^\+?\d{8,15}$/.test(phone)) return json({ error: "بيانات الطلب غير صالحة" }, 400);

  const fieldsIn = body.fields && typeof body.fields === "object" ? (body.fields as Record<string, unknown>) : {};
  const fields: Record<string, string> = {};
  for (const f of GATEWAYS[gateway].fields.filter((x) => !x.secret)) {
    const v = str(fieldsIn[f.key], 300);
    if (!f.pattern.test(v)) return json({ error: "بيانات الربط غير مكتملة" }, 400);
    fields[f.key] = v;
  }
  const secrets = unseal(gateway, str(body.sealed, 4000));
  if (!secrets) return json({ error: "مفاتيح البوابة غير متاحة" }, 400);

  const origin = new URL(req.headers.get("origin") as string).origin;
  const result = await createPayment({
    gateway,
    mode,
    fields,
    secrets,
    amount,
    orderRef,
    returnUrl: `${origin}/track/${encodeURIComponent(orderRef)}`,
    customer: { name, phone },
  });
  if (!result.ok) return json({ error: result.error }, 502);
  return json({ url: result.url ?? null, reference: result.reference ?? null });
}
