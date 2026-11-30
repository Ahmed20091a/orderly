import { describe, expect, it } from "vitest";
import { fetchShopifyOrders, mapShopifyNode, normalizeShopHost, SHOPIFY_API_VERSION } from "@/lib/platforms/shopify-pull";

const node = (over: Record<string, unknown> = {}) => ({
  legacyResourceId: "1001",
  createdAt: "2026-11-30T10:00:00Z",
  phone: null,
  customer: { firstName: "منى", lastName: "سعيد", phone: null },
  shippingAddress: { name: "منى سعيد", phone: "+201001234567", address1: "شارع 1", address2: null, city: "الزقازيق", province: "الشرقية" },
  totalDiscountsSet: { shopMoney: { amount: "10.00" } },
  shippingLine: { originalPriceSet: { shopMoney: { amount: "40.00" } } },
  lineItems: { nodes: [{ title: "قميص", quantity: 2, originalUnitPriceSet: { shopMoney: { amount: "150.00" } } }] },
  ...over,
});
const reply = (nodes: unknown[], hasNext = false, status = 200) =>
  new Response(JSON.stringify({ data: { orders: { nodes, pageInfo: { hasNextPage: hasNext, endCursor: hasNext ? "c" : null } } } }), { status });

describe("shopify pull", () => {
  it("accepts only myshopify.com hosts", () => {
    expect(normalizeShopHost("My-Store")).toBe("my-store.myshopify.com");
    expect(normalizeShopHost("https://my-store.myshopify.com/admin")).toBe("my-store.myshopify.com");
    for (const bad of ["evil.com", "my-store.myshopify.com.evil.com", "127.0.0.1", "a b.myshopify.com", "http://x.myshopify.com@evil.com", "", "-x.myshopify.com"]) {
      expect(normalizeShopHost(bad)).toBeNull();
    }
  });
  it("maps an order", () => {
    const o = mapShopifyNode(node());
    expect(o).toMatchObject({ externalId: "1001", shipping: 40, discount: 10, customer: { name: "منى سعيد", phone: "+201001234567" } });
    expect(o?.items).toEqual([{ name: "قميص", quantity: 2, price: 150 }]);
  });
  it("refuses broken orders", () => {
    expect(mapShopifyNode(node({ lineItems: { nodes: [] } }))).toBeNull();
    expect(mapShopifyNode(node({ lineItems: { nodes: [{ title: "x", quantity: 0, originalUnitPriceSet: { shopMoney: { amount: "1" } } }] } }))).toBeNull();
    expect(mapShopifyNode(node({ legacyResourceId: "" }))).toBeNull();
  });
  it("calls the fixed host with the token header, no redirects, and pages", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const impl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return calls.length === 1 ? reply([node()], true) : reply([node({ legacyResourceId: "1002", createdAt: "2026-11-30T11:00:00Z" })]);
    }) as unknown as typeof fetch;
    const r = await fetchShopifyOrders("my-store.myshopify.com", "shpat_test_token", new Date("2026-11-30T00:00:00Z"), impl);
    expect(r.ok && r.orders.map((o) => o.externalId)).toEqual(["1001", "1002"]);
    expect(r.ok && r.newest).toBe("2026-11-30T11:00:00Z");
    expect(calls[0].url).toBe(`https://my-store.myshopify.com/admin/api/${SHOPIFY_API_VERSION}/graphql.json`);
    expect(calls[0].init.redirect).toBe("error");
    expect((calls[0].init.headers as Record<string, string>)["X-Shopify-Access-Token"]).toBe("shpat_test_token");
  });
  it("reports a rejected token and refuses a bad host without calling out", async () => {
    const denied = (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    expect(await fetchShopifyOrders("my-store.myshopify.com", "t", new Date(), denied)).toEqual({ ok: false, reason: "auth" });
    let called = false;
    const spy = (async () => ((called = true), reply([]))) as unknown as typeof fetch;
    expect(await fetchShopifyOrders("evil.com", "t", new Date(), spy)).toEqual({ ok: false, reason: "error" });
    expect(called).toBe(false);
  });
  it("stops at four pages", async () => {
    let n = 0;
    const impl = (async () => (n++, reply([node({ legacyResourceId: String(n) })], true))) as unknown as typeof fetch;
    const r = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date(), impl);
    expect(n).toBe(4);
    expect(r.ok && r.orders.length).toBe(4);
  });
});
