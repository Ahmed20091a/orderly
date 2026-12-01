import { isGatewayId } from "@/lib/gateways/catalog";
import { createPayment } from "@/lib/gateways/providers";
import { unseal } from "@/lib/gateways/seal";
import { serviceRpc } from "@/lib/supabase/server";
import { json, limited, readBody, sameOrigin } from "../../gateways/guard";

export const runtime = "nodejs";

// Starts an online payment for an order that already exists. The amount, the keys and the customer
// come from the database, so nothing the browser sends can change what is charged.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "طلب غير مسموح" }, 403);
  if (await limited(req, "pay-start", 10)) return json({ error: "محاولات كتير، استنى شوية" }, 429);
  const body = await readBody(req);
  const publicId = typeof body?.publicId === "string" ? body.publicId : "";
  if (!body || !isGatewayId(body.gateway) || body.gateway !== "paymob" || !/^[0-9a-f]{48}$/.test(publicId)) {
    return json({ error: "بيانات غير صالحة" }, 400);
  }
  const prepared = await serviceRpc("prepare_gateway_checkout", { p_public_id: publicId, p_gateway: body.gateway });
  const data = prepared.data as { seller_id: string; amount_cents: number; mode: "test" | "live"; fields: Record<string, string>; sealed: string; customer_name: string; customer_phone: string } | null;
  if (prepared.error || !data) return json({ error: "الدفع الإلكتروني غير متاح للطلب ده" }, 400);
  const secrets = unseal(body.gateway, data.sealed);
  if (!secrets) return json({ error: "الدفع الإلكتروني غير متاح للطلب ده" }, 400);

  // Payment URLs always point at the canonical site, never a mirror the customer happened to use.
  const origin = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "") || new URL(req.headers.get("origin") as string).origin;
  const result = await createPayment({
    gateway: body.gateway,
    mode: data.mode,
    fields: data.fields,
    secrets,
    amount: data.amount_cents / 100,
    orderRef: publicId.slice(0, 32),
    returnUrl: `${origin}/track/${publicId}`,
    notifyUrl: `${origin}/api/webhooks/paymob/${data.seller_id}`,
    customer: { name: data.customer_name, phone: data.customer_phone.replace(/[^0-9+]/g, "") },
  });
  if (!result.ok) return json({ error: result.error }, 502);
  if (result.reference) {
    // binds the order to this exact intention; a callback for any other intention is an order_mismatch
    await serviceRpc("record_gateway_intention", { p_public_id: publicId, p_paymob_order: result.reference });
  }
  return json({ url: result.url ?? null });
}
