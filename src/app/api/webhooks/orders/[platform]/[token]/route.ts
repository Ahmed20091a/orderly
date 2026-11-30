import { unseal } from "@/lib/gateways/seal";
import { hmacBase64Valid, isEasyOrdersStatusEvent, isPlatformId, parseOrder, sharedSecretValid } from "@/lib/platforms/orders";
import { enforceClientLimit, enforceRateLimit } from "@/lib/rate-limit";
import { serviceRpc } from "@/lib/supabase/server";

export const runtime = "nodejs";

const reply = (status: number, body: Record<string, unknown> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// Orders pushed by the merchant's store platform. The secret URL token picks the store; nothing is read
// until the platform's own signature (or shared secret) matches the merchant's sealed secret.
export async function POST(req: Request, ctx: { params: Promise<{ platform: string; token: string }> }) {
  const { platform, token } = await ctx.params;
  if (!isPlatformId(platform) || !/^[0-9a-f]{32}$/.test(token)) return reply(404);
  const byVisitor = await enforceClientLimit("platform-hook", 300, 60 * 1000);
  if (!byVisitor.ok) return reply(429);
  const byToken = await enforceRateLimit("platform-hook-token", token, 120, 60 * 1000);
  if (!byToken.ok) return reply(429);
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > 200_000) return reply(413);
  const raw = await req.text();
  if (raw.length > 200_000) return reply(413);

  const conn = await serviceRpc("get_platform_connection", { p_token: token, p_platform: platform });
  const row = conn.data as { seller_id: string; sealed: string } | null;
  const secrets = row ? unseal(`platform:${platform}`, row.sealed) : null;
  if (!row || !secrets?.secret) return reply(401);

  const valid =
    platform === "shopify"
      ? hmacBase64Valid(raw, req.headers.get("x-shopify-hmac-sha256"), secrets.secret)
      : platform === "woocommerce"
        ? hmacBase64Valid(raw, req.headers.get("x-wc-webhook-signature"), secrets.secret)
        : sharedSecretValid(req.headers.get("secret"), secrets.secret);
  if (!valid) return reply(401);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    // WooCommerce sends a form-encoded ping when a webhook is saved; a signed ping only needs a 200
    return reply(200, { ok: true, ignored: "not_json" });
  }
  if (platform === "woocommerce" && req.headers.get("x-wc-webhook-topic") !== "order.created") return reply(200, { ok: true, ignored: "topic" });
  if (platform === "shopify" && req.headers.get("x-shopify-topic") !== "orders/create") return reply(200, { ok: true, ignored: "topic" });

  if (platform === "easyorders" && isEasyOrdersStatusEvent(body)) return reply(200, { ok: true, ignored: "status" });

  const order = parseOrder(platform, body);
  if (!order) return reply(422, { ok: false });
  const result = await serviceRpc("ingest_platform_order", {
    p_token: token,
    p_platform: platform,
    p_external_id: order.externalId,
    p_customer: order.customer,
    p_items: order.items,
    p_shipping: order.shipping,
    p_discount: order.discount,
  });
  if (result.error) return reply(500);
  if (result.data === "created" || result.data === "duplicate") return reply(200, { ok: true, result: result.data });
  if (result.data === "limit") return reply(429);
  return reply(result.data === "unknown" ? 401 : 422, { ok: false });
}
