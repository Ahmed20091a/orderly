import { paymobHmacValid, readPaymobTransaction } from "@/lib/gateways/paymob-webhook";
import { unseal } from "@/lib/gateways/seal";
import { integrationIdAllowed } from "@/lib/integration-ids";
import { serviceRpc } from "@/lib/supabase/server";
import { limited } from "@/app/api/gateways/guard";

import { notifyOwnerPaymentException } from "@/lib/owner-notify";
import { after } from "next/server";
import { logServerError } from "@/lib/server-log";
import { drainPaymentExceptions } from "@/lib/payment-exceptions";

export const runtime = "nodejs";

// outcomes that leave money held, doubled or attached to the wrong order: the owner is told at once
const ALERT = new Set(["already_paid", "amount_mismatch", "order_closed", "order_mismatch", "currency_mismatch"]);

const reply = (status: number, body: Record<string, unknown> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

// Paymob transaction callback. Nothing is trusted until the signature matches the seller's own key;
// the paid amount is then compared with the order total inside the database.
export async function POST(req: Request, ctx: { params: Promise<{ seller: string }> }) {
  const { seller } = await ctx.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(seller)) return reply(400);
  // Generous per-client ceiling, checked before any database lookup: Paymob sends a handful of
  // callbacks per payment, so this only ever stops floods of unauthenticated requests.
  if (await limited(req, "paymob-webhook", 300)) return reply(429);
  const hmac = new URL(req.url).searchParams.get("hmac") ?? "";
  const text = await req.text();
  if (text.length > 20000) return reply(413);
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return reply(400);
  }
  const obj = payload && typeof payload === "object" ? (payload as Record<string, unknown>).obj : null;
  if (!obj || typeof obj !== "object") return reply(400);

  const cfg = await serviceRpc("get_gateway_for_webhook", { p_seller: seller, p_gateway: "paymob" });
  const row = cfg.data as { mode?: "test" | "live"; fields: Record<string, string>; sealed: string } | null;
  const secrets = row ? unseal("paymob", row.sealed) : null;
  if (!row || !secrets?.hmacSecret) return reply(401);
  if (!paymobHmacValid(obj as Record<string, unknown>, hmac, secrets.hmacSecret)) return reply(401);

  // the gateway row must carry a configured mode: a callback without one is rejected,
  // never guessed as live or test
  const mode = row.mode === "live" ? "live" : row.mode === "test" ? "test" : null;
  if (!mode) return reply(500);
  const tx = readPaymobTransaction(obj as Record<string, unknown>, mode);
  if (!tx) return reply(400);
  if (!integrationIdAllowed(row.fields.integrationId ?? "", tx.integrationId)) return reply(400);

  const result = await serviceRpc("record_gateway_payment", {
    p_seller: seller,
    p_gateway: "paymob",
    p_ref_prefix: tx.refPrefix,
    p_txn: tx.txn,
    p_amount_cents: tx.amountCents,
    p_success: tx.success,
    p_paymob_order: tx.paymobOrderId,
    p_integration: tx.integrationId,
    p_currency: tx.currency,
  });
  if (result.error) return reply(500);
  if (typeof result.data === "string" && ALERT.has(result.data)) {
    // the exception row and its outbox entry are already durably written by record_gateway_payment;
    // this only records whether the email itself went out (the daily cron retries pending rows)
    const notified = await notifyOwnerPaymentException(result.data, tx.amountCents);
    await serviceRpc("record_payment_exception_attempt", { p_txn: tx.txn, p_sent: notified });
  }
  // opportunistic retry, fire-and-forget AFTER the response so the Paymob ack is never
  // delayed: the hosting plan runs the cron at most once a day, so every live webhook call
  // also drains a few due outbox rows and any dead-letter alerts
  after(() => drainPaymentExceptions(5).catch(() => null));
  return reply(200, { result: result.data });
}
