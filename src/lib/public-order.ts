import fields from "./public-order-fields.json";
import type { PublicOrder } from "@/lib/types";

/**
 * The public tracking contract. `public-order-fields.json` is the single list of
 * what an anonymous visitor may receive; the SQL function get_public_order, the
 * demo store and the privacy tests all follow it. Anything not listed is dropped
 * here even if a lower layer returned it by mistake.
 */
export const PUBLIC_ORDER_KEYS: readonly string[] = fields.top;
export const PUBLIC_ITEM_KEYS: readonly string[] = fields.item;

function pick(source: Record<string, unknown>, keys: readonly string[]) {
  const out: Record<string, unknown> = {};
  for (const key of keys) if (Object.hasOwn(source, key)) out[key] = source[key];
  return out;
}

export function toPublicOrder(raw: unknown): PublicOrder | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const clean = pick(source, PUBLIC_ORDER_KEYS);
  const items = Array.isArray(source.items) ? source.items : [];
  clean.items = items.map((item) => pick((item ?? {}) as Record<string, unknown>, PUBLIC_ITEM_KEYS));
  clean.total = Number(source.total);
  clean.storePhone = typeof source.storePhone === "string" && source.storePhone ? source.storePhone : null;
  return clean as unknown as PublicOrder;
}
