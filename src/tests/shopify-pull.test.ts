import { describe, expect, it } from "vitest";
import { fetchShopifyOrders, mapShopifyNode, normalizeShopHost, SHOPIFY_API_VERSION } from "@/lib/platforms/shopify-pull";

const node = (over: Record<string, unknown> = {}) => ({
  legacyResourceId: "1001",
  createdAt: "2026-11-30T10:00:00Z",
  phone: null,
  customer: { firstName: "منى", lastName: "سعيد", phone: null },
  shippingAddress: { name: "منى سعيد", phone: "+201001234567", address1: "شارع 1", address2: null, city: "الزقازيق", province: "الشرقية" },
  totalDiscountsSet: { shopMoney: { amount: "10.00", currencyCode: "EGP" } },
  shippingLine: { originalPriceSet: { shopMoney: { amount: "40.00", currencyCode: "EGP" } } },
  lineItems: { nodes: [{ title: "قميص", quantity: 2, originalUnitPriceSet: { shopMoney: { amount: "150.00", currencyCode: "EGP" } } }] },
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
    expect(mapShopifyNode(node({ lineItems: { nodes: [{ title: "x", quantity: 0, originalUnitPriceSet: { shopMoney: { amount: "1", currencyCode: "EGP" } } }] } }))).toBeNull();
    expect(mapShopifyNode(node({ legacyResourceId: "" }))).toBeNull();
  });
  it("takes the buyer phone from the shipping address, the order, or the customer, in that order", () => {
    expect(mapShopifyNode(node())?.customer.phone).toBe("+201001234567");
    expect(mapShopifyNode(node({ shippingAddress: { name: "منى سعيد", phone: null, address1: "شارع 1", address2: null, city: "الزقازيق", province: "الشرقية" }, phone: "+201009998887" }))?.customer.phone).toBe("+201009998887");
    expect(mapShopifyNode(node({ shippingAddress: { name: "منى سعيد", phone: null, address1: "شارع 1", address2: null, city: "الزقازيق", province: "الشرقية" }, customer: { firstName: "منى", lastName: "سعيد", phone: "+201005554443" } }))?.customer.phone).toBe("+201005554443");
  });
  it("skips an order with no buyer phone anywhere instead of importing it half-empty", () => {
    expect(mapShopifyNode(node({ shippingAddress: { name: "منى سعيد", phone: null, address1: "شارع 1", address2: null, city: "الزقازيق", province: "الشرقية" } }))).toBeNull();
  });
  it("counts phoneless orders in the skipped total of a fetch", async () => {
    const noPhone = node({ legacyResourceId: "1002", shippingAddress: { name: "منى سعيد", phone: null, address1: "شارع 1", address2: null, city: "الزقازيق", province: "الشرقية" } });
    const f = (async () => reply([noPhone, node()])) as unknown as typeof fetch;
    const r = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date("2026-11-30T00:00:00Z"), f);
    expect(r).toMatchObject({ ok: true, skipped: 1 });
    if (r.ok) expect(r.orders).toHaveLength(1);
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

  it("pulls at most 200 orders per run and keeps the cursor at the last one it took, so the next run continues", async () => {
    let page = 0;
    const impl = (async () => {
      const start = page * 50;
      page++;
      const nodes = Array.from({ length: 50 }, (_, i) => node({ legacyResourceId: String(start + i + 1), createdAt: new Date(Date.UTC(2026, 10, 30, 0, 0, start + i)).toISOString() }));
      return reply(nodes, true);
    }) as unknown as typeof fetch;
    const r = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date("2026-11-30T00:00:00Z"), impl);
    expect(page).toBe(4);
    expect(r.ok && r.orders.length).toBe(200);
    expect(r.ok && r.newest).toBe(new Date(Date.UTC(2026, 10, 30, 0, 0, 199)).toISOString());
  });
  it("asks for orders from the cursor time inclusive, so orders sharing the last second are not lost", async () => {
    let body = "";
    const impl = (async (_u: string, init: RequestInit) => {
      body = String(init.body);
      return reply([]);
    }) as unknown as typeof fetch;
    await fetchShopifyOrders("my-store.myshopify.com", "t", new Date("2026-11-30T00:00:00Z"), impl);
    expect(body).toContain("created_at:>=");
  });
  it("sorts by id and asks only for ids above the saved id cursor, and reports the highest id it took", async () => {
    let body = "";
    const impl = (async (_u: string, init: RequestInit) => {
      body = String(init.body);
      return reply([node({ legacyResourceId: "4001" }), node({ legacyResourceId: "4003" }), node({ legacyResourceId: "4002" })]);
    }) as unknown as typeof fetch;
    const r = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date("2026-11-30T00:00:00Z"), impl, 4000);
    expect(body).toContain("id:>4000");
    expect(body).toContain("sortKey: ID");
    expect(r.ok && r.newestId).toBe("4003");
  });
  it("a burst of 500 orders in one single second is taken 200 at a time across runs without loss", async () => {
    const all = Array.from({ length: 500 }, (_, i) => 9000 + i);
    const at = "2026-11-30T10:00:00.000Z";
    let cursor = 0;
    const seen: number[] = [];
    for (let run = 0; run < 4; run++) {
      const impl = (async (_u: string, init: RequestInit) => {
        const vars = JSON.parse(String(init.body)).variables as { q: string; after: string | null };
        const m = /id:>(\d+)/.exec(vars.q);
        const floor = m ? Number(m[1]) : 0;
        const pool = all.filter((id) => id > floor);
        const start = vars.after ? Number(vars.after) : 0;
        const slice = pool.slice(start, start + 50);
        return new Response(JSON.stringify({ data: { orders: { nodes: slice.map((id) => node({ legacyResourceId: String(id), createdAt: at })), pageInfo: { hasNextPage: start + 50 < pool.length, endCursor: String(start + 50) } } } }));
      }) as unknown as typeof fetch;
      const r = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date(at), impl, cursor);
      if (!r.ok) throw new Error("pull failed");
      r.orders.forEach((o) => seen.push(Number(o.externalId)));
      if (r.newestId) cursor = Number(r.newestId);
    }
    expect(seen.length).toBe(500);
    expect(new Set(seen).size).toBe(500);
  });
  it("refuses an order with more than one page of lines, and accepts exactly 50", () => {
    const line = { title: "x", quantity: 1, originalUnitPriceSet: { shopMoney: { amount: "5.00", currencyCode: "EGP" } } };
    expect(mapShopifyNode(node({ lineItems: { pageInfo: { hasNextPage: true }, nodes: Array.from({ length: 50 }, () => line) } }))).toBeNull();
    const ok = mapShopifyNode(node({ lineItems: { pageInfo: { hasNextPage: false }, nodes: Array.from({ length: 50 }, () => line) } }));
    expect(ok?.items.length).toBe(50);
  });
  it("stops reading an answer larger than 1 MB and reports an error, including on the permission fallback", async () => {
    let cancelled = false;
    const big = () =>
      new Response(
        new ReadableStream({
          pull(c) {
            c.enqueue(new Uint8Array(400_000));
          },
          cancel() {
            cancelled = true;
          },
        }),
        { status: 200 },
      );
    const r = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date(), (async () => big()) as unknown as typeof fetch);
    expect(r).toEqual({ ok: false, reason: "bad_response" });
    expect(cancelled).toBe(true);
    // permission-denied first, then a huge fallback answer: no import, and no unbounded read either
    let n = 0;
    const denied = new Response(JSON.stringify({ errors: [{ extensions: { code: "ACCESS_DENIED" } }], data: null }), { status: 200 });
    const r2 = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date(), (async () => (n++ === 0 ? denied : big())) as unknown as typeof fetch);
    expect(r2.ok).toBe(false);
    expect(n).toBe(2);
  });

  it("a store that hides customer data gets reason pii and nothing is imported; a store that denies even the light query gets auth", async () => {
    const deniedBody = JSON.stringify({ errors: [{ extensions: { code: "ACCESS_DENIED" } }], data: null });
    const clean = () => reply([node()]);
    let n = 0;
    const pii = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date(), (async () => (n++ === 0 ? new Response(deniedBody) : clean())) as unknown as typeof fetch);
    expect(pii).toEqual({ ok: false, reason: "pii" });
    let m = 0;
    const auth = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date(), (async () => (m++ < 2 ? new Response(deniedBody) : clean())) as unknown as typeof fetch);
    expect(auth).toEqual({ ok: false, reason: "auth" });
    // a GraphQL rate limit is its own reason, any other GraphQL error stays a plain error
    const thr = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date(), (async () => new Response(JSON.stringify({ errors: [{ extensions: { code: "THROTTLED" } }] }))) as unknown as typeof fetch);
    expect(thr).toEqual({ ok: false, reason: "throttled" });
    const other = await fetchShopifyOrders("my-store.myshopify.com", "t", new Date(), (async () => new Response(JSON.stringify({ errors: [{ message: "boom" }] }))) as unknown as typeof fetch);
    expect(other).toEqual({ ok: false, reason: "error" });
  });

  it("names the cause of every failure: http status, network, bad body", async () => {
    const run = (f: unknown) => fetchShopifyOrders("my-store.myshopify.com", "t", new Date(), f as typeof fetch);
    const st = (n: number) => async () => new Response("x", { status: n });
    expect(await run(st(401))).toEqual({ ok: false, reason: "auth" });
    expect(await run(st(403))).toEqual({ ok: false, reason: "auth" });
    expect(await run(st(429))).toEqual({ ok: false, reason: "throttled" });
    for (const n of [402, 404, 423, 500, 502, 503]) expect(await run(st(n))).toEqual({ ok: false, reason: "unavailable" });
    expect(await run(st(400))).toEqual({ ok: false, reason: "error" });
    expect(await run(async () => { throw new Error("timeout"); })).toEqual({ ok: false, reason: "network" });
    expect(await run(async () => new Response("<html>"))).toEqual({ ok: false, reason: "bad_response" });
    expect(await run(async () => new Response("[1]"))).toEqual({ ok: false, reason: "bad_response" });
    expect(await run(async () => new Response(JSON.stringify({ data: {} })))).toEqual({ ok: false, reason: "bad_response" });
  });
});
