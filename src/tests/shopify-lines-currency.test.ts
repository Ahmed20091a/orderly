import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mapShopifyNode } from "@/lib/platforms/shopify-pull";

const line = (i: number, cur = "EGP") => ({ title: "x" + i, quantity: 1, originalUnitPriceSet: { shopMoney: { amount: "10.00", currencyCode: cur } } });
const order = (n: number, over: Record<string, unknown> = {}, hasNext = false) => ({
  legacyResourceId: "5001",
  phone: "+201001234567",
  customer: { firstName: "منى", lastName: "س" },
  shippingAddress: { name: "منى س", phone: "+201001234567", address1: "ش 1", city: "ز" },
  totalDiscountsSet: { shopMoney: { amount: "0", currencyCode: "EGP" } },
  shippingLine: { originalPriceSet: { shopMoney: { amount: "40", currencyCode: "EGP" } } },
  lineItems: { pageInfo: { hasNextPage: hasNext }, nodes: Array.from({ length: n }, (_, i) => line(i)) },
  ...over,
});

describe("line item limits match the database (ingest accepts 1 to 50)", () => {
  it("20, 21 and 50 lines map and are all kept", () => {
    for (const n of [20, 21, 50]) expect(mapShopifyNode(order(n))?.items).toHaveLength(n);
  });
  it("51 lines (a second page exists) is refused, never imported with lines missing", () => {
    expect(mapShopifyNode(order(50, {}, true))).toBeNull();
  });
  it("the ingest SQL limit is 50 and the mapper never sends more", () => {
    const sql = readFileSync("supabase/migrations/0121_ingest_50_lines_reenable_pull.sql", "utf8");
    expect(sql).toContain("jsonb_array_length(p_items) not between 1 and 50");
    expect(readFileSync("src/lib/platforms/shopify-pull.ts", "utf8")).toContain("lineItems(first: 50)");
  });
});

describe("currency", () => {
  it("EGP orders map", () => expect(mapShopifyNode(order(1))).not.toBeNull());
  it("a line, shipping or discount in another currency refuses the whole order", () => {
    expect(mapShopifyNode(order(1, { lineItems: { pageInfo: { hasNextPage: false }, nodes: [line(0, "USD")] } }))).toBeNull();
    expect(mapShopifyNode(order(1, { shippingLine: { originalPriceSet: { shopMoney: { amount: "4", currencyCode: "USD" } } } }))).toBeNull();
    expect(mapShopifyNode(order(1, { totalDiscountsSet: { shopMoney: { amount: "1", currencyCode: "EUR" } } }))).toBeNull();
  });
  it("the query asks Shopify for the currency code", () => {
    expect(readFileSync("src/lib/platforms/shopify-pull.ts", "utf8")).toContain("shopMoney { amount currencyCode }");
  });
});

describe("migration 0121 reconnect rules", () => {
  const sql = readFileSync("supabase/migrations/0121_ingest_50_lines_reenable_pull.sql", "utf8");
  it("re-enables a pull-only connection, refuses to silently re-enable a webhook one", () => {
    expect(sql).toContain("if c.sealed = 'pull-only-no-webhook-secret-set' then");
    expect(sql).toContain("raise exception 'connection_disabled'");
    expect(sql).not.toMatch(/delete from|drop table|truncate/i);
  });
});

describe("token field", () => {
  it("is a password field", () => {
    const src = readFileSync("src/components/dashboard/shopify-pull-card.tsx", "utf8");
    expect(src).toMatch(/id="pull-token"[^>]*type="password"/);
  });
});

describe("strict currency: only an explicit EGP is accepted", () => {
  const money = (cur: unknown) => ({ shopMoney: cur === "__missing__" ? { amount: "10" } : { amount: "10", currencyCode: cur } });
  for (const cur of ["__missing__", null, "", "egp", "USD"] as const) {
    const label = cur === "__missing__" ? "missing" : JSON.stringify(cur);
    it(`currencyCode ${label} is refused on a line, on shipping and on a discount`, () => {
      const base = order(1);
      expect(mapShopifyNode({ ...base, lineItems: { pageInfo: { hasNextPage: false }, nodes: [{ title: "x", quantity: 1, originalUnitPriceSet: money(cur) }] } })).toBeNull();
      expect(mapShopifyNode({ ...base, shippingLine: { originalPriceSet: money(cur) } })).toBeNull();
      expect(mapShopifyNode({ ...base, totalDiscountsSet: money(cur) })).toBeNull();
    });
  }
  it("a clean EGP order still maps", () => expect(mapShopifyNode(order(2))).not.toBeNull());
});

describe("orders over 50 lines raise the skipped count", () => {
  it("fetchShopifyOrders counts the refused order as skipped and still returns the good one", async () => {
    const good = { ...order(2), legacyResourceId: "6001", createdAt: "2026-12-01T10:00:00Z" };
    const tooBig = { ...order(50, {}, true), legacyResourceId: "6002", createdAt: "2026-12-01T10:00:01Z" };
    const impl = (async () => new Response(JSON.stringify({ data: { orders: { nodes: [good, tooBig], pageInfo: { hasNextPage: false, endCursor: null } } } }), { status: 200 })) as unknown as typeof fetch;
    const { fetchShopifyOrders } = await import("@/lib/platforms/shopify-pull");
    const r = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date("2026-12-01T00:00:00Z"), impl);
    if (!r.ok) throw new Error("pull failed");
    expect(r.orders.map((o) => o.externalId)).toEqual(["6001"]);
    expect(r.skipped).toBe(1);
  });
});

describe("live probe scripts", () => {
  const plan = readFileSync("supabase/tests/plan_limit_live_probe.sql", "utf8");
  const pull = readFileSync("supabase/tests/shopify_pull_live_probe.sql", "utf8");
  it("pass the seller through a transaction-local setting, never a psql variable inside a $$ body", () => {
    for (const s of [plan, pull]) {
      expect(s).toContain("select set_config('probe.seller', :'seller', true);");
      expect(s).toContain("current_setting('probe.seller')");
      const body = s.slice(s.indexOf("do $$"), s.lastIndexOf("end $$;"));
      expect(body).not.toContain(":'seller'");
      expect(s.trim().split("\n").filter((l) => l === "rollback;")).toHaveLength(1);
      expect(s).not.toMatch(/delete from|drop table|truncate/i);
    }
  });
  it("assert every outcome by raising on a mismatch", () => {
    expect((plan.match(/raise exception 'FAIL/g) ?? []).length).toBeGreaterThanOrEqual(8);
    expect((pull.match(/raise exception 'FAIL/g) ?? []).length).toBeGreaterThanOrEqual(6);
    for (const part of ["free plan at limit", "one before the limit", "paid plan at the limit", "expired plan", "line counts"]) expect(plan).toContain(part);
  });
});
