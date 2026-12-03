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
