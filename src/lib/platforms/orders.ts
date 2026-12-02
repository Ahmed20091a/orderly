import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const PLATFORM_IDS = ["shopify", "woocommerce", "easyorders"] as const;
export type PlatformId = (typeof PLATFORM_IDS)[number];
export const isPlatformId = (v: string): v is PlatformId => (PLATFORM_IDS as readonly string[]).includes(v);

export interface ParsedOrder {
  externalId: string;
  customer: { name: string; phone: string; address: string };
  items: { name: string; quantity: number; price: number }[];
  shipping: number;
  discount: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 300) => (typeof v === "string" || typeof v === "number" ? String(v).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");

/** Money from a string or number, in whole piasters. Anything that is not a plain non-negative amount is refused (null). */
export function money(v: unknown): number | null {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(s)) return null;
  const n = Math.round(Number(s) * 100) / 100;
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? n : null;
}

function safeEqual(a: Buffer, b: Buffer) {
  return a.length === b.length && timingSafeEqual(a, b);
}
/** Shopify and WooCommerce both sign the raw body with HMAC-SHA256 and send it base64 encoded. */
export function hmacBase64Valid(raw: string, header: string | null, secret: string): boolean {
  if (!header || !secret || header.length > 200) return false;
  const expected = createHmac("sha256", secret).update(raw, "utf8").digest();
  let got: Buffer;
  try {
    got = Buffer.from(header.trim(), "base64");
  } catch {
    return false;
  }
  return safeEqual(expected, got);
}
/** EasyOrders sends the secret it generated in a header (a shared secret, not a signature). Compared as hashes in constant time. */
export function sharedSecretValid(header: string | null, secret: string): boolean {
  if (!header || !secret || header.length > 500) return false;
  const h = (x: string) => createHash("sha256").update(x, "utf8").digest();
  return safeEqual(h(header.trim()), h(secret));
}

const joinName = (...p: unknown[]) => p.map((x) => str(x, 60)).filter(Boolean).join(" ").slice(0, 80);
const joinAddr = (...p: unknown[]) => p.map((x) => str(x, 120)).filter(Boolean).join("، ").slice(0, 300);

export function parseShopify(body: unknown): ParsedOrder | null {
  if (!isObj(body)) return null;
  const id = str(body.id, 64);
  if (!id) return null;
  const ship = isObj(body.shipping_address) ? body.shipping_address : {};
  const bill = isObj(body.billing_address) ? body.billing_address : {};
  const cust = isObj(body.customer) ? body.customer : {};
  const phone = str(ship.phone) || str(body.phone) || str(bill.phone) || str(cust.phone);
  const name = str(ship.name, 80) || joinName(cust.first_name, cust.last_name) || str(bill.name, 80);
  const lines = Array.isArray(body.line_items) ? body.line_items : [];
  const items: ParsedOrder["items"] = [];
  for (const l of lines) {
    if (!isObj(l)) return null;
    const price = money(l.price);
    const quantity = Number(l.quantity);
    if (price === null || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return null;
    items.push({ name: str(l.title, 120) || str(l.name, 120) || "منتج", quantity, price });
  }
  let shipping = 0;
  for (const s of Array.isArray(body.shipping_lines) ? body.shipping_lines : []) {
    const p = isObj(s) ? money(s.price) : null;
    if (p === null) return null;
    shipping += p;
  }
  const discount = body.total_discounts === undefined ? 0 : money(body.total_discounts);
  if (discount === null || items.length === 0) return null;
  return { externalId: id, customer: { name, phone, address: joinAddr(ship.address1, ship.address2, ship.city, ship.province) }, items, shipping: Math.round(shipping * 100) / 100, discount };
}

export function parseWoo(body: unknown): ParsedOrder | null {
  if (!isObj(body)) return null;
  const id = str(body.id, 64);
  if (!id) return null;
  const bill = isObj(body.billing) ? body.billing : {};
  const ship = isObj(body.shipping) ? body.shipping : {};
  const items: ParsedOrder["items"] = [];
  for (const l of Array.isArray(body.line_items) ? body.line_items : []) {
    if (!isObj(l)) return null;
    const price = money(l.price);
    const quantity = Number(l.quantity);
    if (price === null || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return null;
    items.push({ name: str(l.name, 120) || "منتج", quantity, price });
  }
  const shipping = body.shipping_total === undefined || body.shipping_total === "" ? 0 : money(body.shipping_total);
  // discount_total must still be a valid amount, but it is NOT subtracted again: WooCommerce's line item `price` is already
  // the discounted unit price (line total / quantity, before tax), so the discount is inside the prices.
  const discountField = body.discount_total === undefined || body.discount_total === "" ? 0 : money(body.discount_total);
  const discount = 0;
  if (shipping === null || discountField === null || items.length === 0) return null;
  const name = joinName(ship.first_name, ship.last_name) || joinName(bill.first_name, bill.last_name);
  const phone = str(ship.phone) || str(bill.phone);
  return { externalId: id, customer: { name, phone, address: joinAddr(ship.address_1 || bill.address_1, ship.address_2 || bill.address_2, ship.city || bill.city, ship.state || bill.state) }, items, shipping, discount };
}

/**
 * EasyOrders. Field names follow the official webhook page (public-api-docs.easy-orders.net/docs/webhooks, order created
 * example): id, cost, shipping_cost, total_cost, full_name, phone, government, address, payment_method and
 * cart_items[] with price, quantity and product.name. Checked against that documented example, never against a real store.
 * Anything that does not look like it is refused instead of guessed.
 */
export function parseEasyOrders(body: unknown): ParsedOrder | null {
  if (!isObj(body)) return null;
  const id = str(body.id, 64);
  const items: ParsedOrder["items"] = [];
  for (const l of Array.isArray(body.cart_items) ? body.cart_items : []) {
    if (!isObj(l)) return null;
    const product = isObj(l.product) ? l.product : {};
    const price = money(l.price);
    const quantity = Number(l.quantity);
    if (price === null || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return null;
    items.push({ name: str(product.name, 120) || str(l.name, 120) || "منتج", quantity, price });
  }
  const shipping = body.shipping_cost === undefined || body.shipping_cost === null ? 0 : money(body.shipping_cost);
  if (!id || shipping === null || items.length === 0) return null;
  return { externalId: id, customer: { name: str(body.full_name, 80), phone: str(body.phone), address: joinAddr(body.address, body.government) }, items, shipping, discount: 0 };
}

/** EasyOrders also posts status changes (event_type "order-status-update", no cart). They are not orders, so they are skipped, not failed. */
export function isEasyOrdersStatusEvent(body: unknown): boolean {
  return isObj(body) && body.event_type === "order-status-update";
}

export function parseOrder(platform: PlatformId, body: unknown): ParsedOrder | null {
  return platform === "shopify" ? parseShopify(body) : platform === "woocommerce" ? parseWoo(body) : parseEasyOrders(body);
}
