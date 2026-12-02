import { createHmac, timingSafeEqual } from "node:crypto";

// Field order is fixed by Paymob for the transaction callback signature.
const ORDER = [
  "amount_cents",
  "created_at",
  "currency",
  "error_occured",
  "has_parent_transaction",
  "id",
  "integration_id",
  "is_3d_secure",
  "is_auth",
  "is_capture",
  "is_refunded",
  "is_standalone_payment",
  "is_voided",
  "order.id",
  "owner",
  "pending",
  "source_data.pan",
  "source_data.sub_type",
  "source_data.type",
  "success",
] as const;

function pick(obj: Record<string, unknown>, path: string): string {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (!cur || typeof cur !== "object") return "";
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur === null || cur === undefined ? "" : String(cur);
}

export function paymobHmac(obj: Record<string, unknown>, secret: string): string {
  return createHmac("sha512", secret).update(ORDER.map((k) => pick(obj, k)).join("")).digest("hex");
}

export function paymobHmacValid(obj: Record<string, unknown>, given: string, secret: string): boolean {
  if (!/^[0-9a-f]{128}$/i.test(given)) return false;
  const a = Buffer.from(paymobHmac(obj, secret), "hex");
  const b = Buffer.from(given.toLowerCase(), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface PaymobResult {
  success: boolean;
  refPrefix: string;
  txn: string;
  amountCents: number;
  integrationId: string;
  /** Paymob's own order id (obj.order.id); the intention reference above must map to the same one every time. */
  paymobOrderId: string;
  /** The currency the money actually moved in; the database compares it with the seller's stored currency. */
  currency: string;
}

/** Reads the fields the app needs, after the signature has been checked. The gateway's
 * configured mode is REQUIRED: a live callback is only paid in live mode, a test callback
 * only in test mode — there is no "accept either" path. */
export function readPaymobTransaction(obj: Record<string, unknown>, mode: "test" | "live"): PaymobResult | null {
  const order = obj.order && typeof obj.order === "object" ? (obj.order as Record<string, unknown>) : {};
  const ref = typeof order.merchant_order_id === "string" ? order.merchant_order_id : "";
  const amount = Number(obj.amount_cents);
  const txn = pick(obj, "id");
  const paymobOrderId = pick(obj, "order.id");
  // is_live must be a real boolean: a callback without it is rejected, never treated as a match
  if (typeof obj.is_live !== "boolean") return null;
  // a callback in the wrong mode (test txn on a live gateway or the reverse) is rejected
  // outright, never recorded as an unpaid attempt
  if (obj.is_live !== (mode === "live")) return null;
  if (!/^[0-9a-f]{32}$/.test(ref) || !txn || !/^\d{1,20}$/.test(paymobOrderId) || !Number.isInteger(amount) || amount < 0) return null;
  const clean = obj.success === true && obj.pending === false && obj.error_occured === false && obj.is_refunded !== true && obj.is_voided !== true && obj.is_auth !== true && obj.is_capture !== true && obj.currency === "EGP";
  return { success: clean, refPrefix: ref, txn, amountCents: amount, integrationId: pick(obj, "integration_id"), paymobOrderId, currency: pick(obj, "currency") };
}
