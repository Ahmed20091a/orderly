import { money, type ParsedOrder } from "./orders";

// Shopify Admin GraphQL, orders query (shopify.dev/docs/api/admin-graphql). Needs the read_orders scope.
export const SHOPIFY_API_VERSION = "2026-07";
const HOST = /^[a-z0-9](?:[a-z0-9-]{0,59}[a-z0-9])?\.myshopify\.com$/;
const MAX_BYTES = 1_000_000;

/** Accepts "name", "name.myshopify.com" or a pasted https address, and returns the fixed-form host, or null. */
export function normalizeShopHost(input: string): string | null {
  let v = input.trim().toLowerCase();
  v = v.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (/^[a-z0-9][a-z0-9-]{0,60}$/.test(v)) v += ".myshopify.com";
  return HOST.test(v) ? v : null;
}

const FULL_QUERY = `query($q: String!, $after: String) {
  orders(first: 50, after: $after, query: $q, sortKey: ID) {
    pageInfo { hasNextPage endCursor }
    nodes {
      legacyResourceId createdAt phone
      customer { firstName lastName phone }
      shippingAddress { name phone address1 address2 city province }
      totalDiscountsSet { shopMoney { amount currencyCode } }
      shippingLine { originalPriceSet { shopMoney { amount currencyCode } } }
      lineItems(first: 50) { pageInfo { hasNextPage } nodes { title quantity originalUnitPriceSet { shopMoney { amount currencyCode } } } }
    }
  }
}`;

// Used only to tell "the store hides customer data" apart from "the key is wrong". It is a diagnosis, not an import path:
// orders without a buyer phone cannot be fulfilled, so nothing is imported from this query.
const LEAN_QUERY = `query($q: String!, $after: String) {
  orders(first: 50, after: $after, query: $q, sortKey: ID) {
    pageInfo { hasNextPage endCursor }
    nodes {
      legacyResourceId createdAt
      totalDiscountsSet { shopMoney { amount currencyCode } }
      shippingLine { originalPriceSet { shopMoney { amount currencyCode } } }
      lineItems(first: 50) { pageInfo { hasNextPage } nodes { title quantity originalUnitPriceSet { shopMoney { amount currencyCode } } } }
    }
  }
}`;

/** Reads the body chunk by chunk and stops as soon as it is larger than the cap, so a huge answer is never held in memory. */
async function readLimited(res: Response): Promise<string | null> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES || !res.body) return null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return size ? new TextDecoder().decode(all) : null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");
/** Orderly keeps every amount in Egyptian pounds. A Shopify amount in another currency is never stored as pounds: the whole order is refused (counted as skipped). */
const amount = (v: unknown) => {
  if (!isObj(v) || !isObj(v.shopMoney)) return null;
  const cur = v.shopMoney.currencyCode;
  if (cur !== "EGP") return null; // strict: a missing, null or any other currency code is refused, never assumed to be pounds
  return money(v.shopMoney.amount);
};

export function mapShopifyNode(node: unknown): ParsedOrder | null {
  if (!isObj(node)) return null;
  const id = text(String(node.legacyResourceId ?? ""), 64);
  if (!id) return null;
  const ship = isObj(node.shippingAddress) ? node.shippingAddress : {};
  const cust = isObj(node.customer) ? node.customer : {};
  const items: ParsedOrder["items"] = [];
  // an order with more lines than one page holds is refused, never imported with some lines missing
  if (isObj(node.lineItems) && isObj(node.lineItems.pageInfo) && node.lineItems.pageInfo.hasNextPage === true) return null;
  const lines = isObj(node.lineItems) && Array.isArray(node.lineItems.nodes) ? node.lineItems.nodes : [];
  for (const l of lines) {
    if (!isObj(l)) return null;
    const price = amount(l.originalUnitPriceSet);
    const quantity = Number(l.quantity);
    if (price === null || !Number.isInteger(quantity) || quantity < 1 || quantity > 1000) return null;
    items.push({ name: text(l.title, 120) || "منتج", quantity, price });
  }
  const shipping = isObj(node.shippingLine) ? amount(node.shippingLine.originalPriceSet) : 0;
  // a discount in another currency refuses the order; an absent discount is zero
  const discount = node.totalDiscountsSet === undefined || node.totalDiscountsSet === null ? 0 : amount(node.totalDiscountsSet);
  if (discount === null) return null;
  if (shipping === null || items.length === 0) return null;
  const name = text(ship.name, 80) || [text(cust.firstName, 40), text(cust.lastName, 40)].filter(Boolean).join(" ");
  // minimum buyer data: a reachable phone from the shipping address, the order, or the customer record.
  // Without one the order is skipped here and counted, never imported half-empty.
  const phone = text(ship.phone, 30) || text(node.phone, 30) || text(cust.phone, 30);
  if (!phone) return null;
  const address = [ship.address1, ship.address2, ship.city, ship.province].map((x) => text(x, 120)).filter(Boolean).join("، ").slice(0, 300);
  return { externalId: id, customer: { name, phone, address }, items, shipping, discount };
}

/**
 * Why a pull failed, as a stored status the seller and the owner can act on:
 * auth = Shopify refused the key (401/403 or ACCESS_DENIED), pii = the store hides customer data, throttled = Shopify rate limit (429 or THROTTLED),
 * unavailable = the store is frozen, locked, gone or Shopify is down (402/404/423/5xx), network = no answer in time (timeout, DNS, TLS),
 * bad_response = an answer that is not valid Shopify JSON (not JSON, too large, wrong shape), error = any other GraphQL error.
 */
export type PullFailure = "auth" | "pii" | "throttled" | "unavailable" | "network" | "bad_response" | "error";

/** One place that turns an HTTP status into a reason, so the mapping is testable. */
export function reasonForHttpStatus(status: number): PullFailure {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "throttled";
  if (status === 402 || status === 404 || status === 423 || status >= 500) return "unavailable";
  return "error";
}

export type PullResult =
  | { ok: true; orders: ParsedOrder[]; skipped: number; newest: string | null; newestId: string | null }
  | { ok: false; reason: PullFailure };

/**
 * Reads orders created at or after `since` whose id is above `sinceId`, oldest id first. At most 4 pages (200 orders) per run.
 * The id cursor is what lets a burst of orders in one single second move forward across runs. No redirects, 10 s limit per call, 1 MB response cap.
 */
export async function fetchShopifyOrders(host: string, token: string, since: Date, fetchImpl: typeof fetch = fetch, sinceId = 0, pageLimit = 4): Promise<PullResult> {
  if (!HOST.test(host)) return { ok: false, reason: "error" };
  const orders: ParsedOrder[] = [];
  let skipped = 0;
  let newest: string | null = null;
  let newestId: bigint | null = null;
  let after: string | null = null;
  const query = FULL_QUERY;
  const maxPages = Math.min(4, Math.max(1, Math.floor(pageLimit)));
  const search = `created_at:>='${since.toISOString()}'${Number.isSafeInteger(sinceId) && sinceId > 0 ? ` AND id:>${sinceId}` : ""}`;
  for (let page = 0; page < maxPages; page++) {
    let res: Response;
    try {
      res = await fetchImpl(`https://${host}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
        body: JSON.stringify({ query, variables: { q: search, after } }),
      });
    } catch {
      return { ok: false, reason: "network" };
    }
    if (!res.ok) return { ok: false, reason: reasonForHttpStatus(res.status) };
    const raw = await readLimited(res);
    if (!raw) return { ok: false, reason: "bad_response" };
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return { ok: false, reason: "bad_response" };
    }
    if (!isObj(json)) return { ok: false, reason: "bad_response" };
    if (Array.isArray(json.errors) && json.errors.length > 0) {
      if (json.errors.some((e) => isObj(e) && isObj(e.extensions) && e.extensions.code === "THROTTLED")) return { ok: false, reason: "throttled" };
      const denied = json.errors.every((e) => isObj(e) && isObj(e.extensions) && e.extensions.code === "ACCESS_DENIED");
      if (!denied) return { ok: false, reason: "error" };
      // Orders without a buyer phone cannot be fulfilled, so a store that hides customer data is reported, not half-imported.
      if (query === FULL_QUERY) {
        const probe = await fetchImpl(`https://${host}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
          headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
          body: JSON.stringify({ query: LEAN_QUERY, variables: { q: search, after: null } }),
        }).catch(() => null);
        const probeRaw = probe && probe.ok ? await readLimited(probe) : null;
        let body: unknown = null;
        try {
          body = probeRaw ? JSON.parse(probeRaw) : null;
        } catch {
          body = null;
        }
        const clean = isObj(body) && isObj(body.data) && !(Array.isArray(body.errors) && body.errors.length > 0);
        return { ok: false, reason: clean ? "pii" : "auth" };
      }
      return { ok: false, reason: "auth" };
    }
    const conn = isObj(json.data) && isObj(json.data.orders) ? json.data.orders : null;
    if (!conn || !Array.isArray(conn.nodes)) return { ok: false, reason: "bad_response" };
    for (const n of conn.nodes) {
      const parsed = mapShopifyNode(n);
      if (parsed) orders.push(parsed);
      else skipped++;
      if (isObj(n) && typeof n.createdAt === "string" && (!newest || n.createdAt > newest)) newest = n.createdAt;
      if (isObj(n) && /^[0-9]{1,18}$/.test(String(n.legacyResourceId ?? ""))) {
        const id = BigInt(String(n.legacyResourceId));
        if (newestId === null || id > newestId) newestId = id;
      }
    }
    const info = isObj(conn.pageInfo) ? conn.pageInfo : {};
    if (info.hasNextPage !== true || typeof info.endCursor !== "string") break;
    after = info.endCursor;
  }
  return { ok: true, orders, skipped, newest, newestId: newestId === null ? null : newestId.toString() };
}
