import { beforeEach, describe, expect, it, vi } from "vitest";

// A small in-memory stand-in for the three database functions the pull uses (same rules: duplicate ids ignored, 300 per day, cursor only moves when told to).
const db = { since: "2026-11-30T00:00:00.000Z", imported: new Set<string>(), finished: [] as { status: string; since: string | null }[], failIngestAt: -1, planLimitAt: -1, failFinish: false, failAdvance: false, calls: 0, sinceId: 0 };
vi.mock("@/lib/supabase/server", () => ({
  serviceRpc: async (name: string, args: Record<string, unknown>) => {
    if (name === "get_platform_pull") return { data: { token: "ct", host: "my-store.myshopify.com", sealed: "x", since: db.since, since_id: db.sinceId }, error: null };
    if (name === "ingest_platform_order") {
      db.calls++;
      if (db.calls === db.planLimitAt) return { data: null, error: { message: "free_plan_limit_reached" } };
      if (db.calls === db.failIngestAt) return { data: null, error: { message: "boom" } };
      const id = String(args.p_external_id);
      if (db.imported.has(id)) return { data: "duplicate", error: null };
      if (db.imported.size >= 300) return { data: "limit", error: null };
      db.imported.add(id);
      return { data: "created", error: null };
    }
    if (name === "finish_platform_pull") {
      if (db.failFinish) return { data: null, error: { message: "boom" } };
      db.finished.push({ status: String(args.p_status), since: (args.p_since as string | null) ?? null });
      if (args.p_since) db.since = String(args.p_since);
      if (args.p_since_id) db.sinceId = Math.max(db.sinceId, Number(args.p_since_id));
      return { data: null, error: null };
    }
    if (name === "advance_platform_pull_cursor") {
      if (db.failAdvance) return { data: null, error: { message: "boom" } };
      db.sinceId = Math.max(db.sinceId, Number(args.p_id));
      return { data: null, error: null };
    }
    return { data: null, error: null };
  },
}));
vi.mock("@/lib/gateways/seal", () => ({ unseal: () => ({ token: "shpat_x" }) }));

import { syncShopify } from "@/lib/platforms/pull-sync";
import { fetchShopifyOrders, normalizeShopHost } from "@/lib/platforms/shopify-pull";

describe("shopify host validation (network layer, item 11.3 finding 3)", () => {
  const noFetch = (() => { throw new Error("fetch must not be called for a rejected host"); }) as unknown as typeof fetch;
  it("rejects non-canonical hosts without any network call", async () => {
    for (const bad of ["evil.com", "127.0.0.1", "localhost", "169.254.169.254", "x.myshopify.com.evil.com", "x-.myshopify.com", "-x.myshopify.com", "x.myshopify.com:443"]) {
      const r = await fetchShopifyOrders(bad, "t", new Date(), noFetch);
      expect(r.ok, bad).toBe(false);
    }
  });
  it("normalizes pasted input to the canonical host and rejects the rest", () => {
    expect(normalizeShopHost("My-Shop")).toBe("my-shop.myshopify.com");
    expect(normalizeShopHost("https://my-shop.myshopify.com/admin")).toBe("my-shop.myshopify.com");
    expect(normalizeShopHost("x-.myshopify.com")).toBeNull();
    expect(normalizeShopHost("evil.com")).toBeNull();
  });
});

type O = { id: string; at: string };
const mkOrders = (n: number, stamp: (i: number) => string): O[] => Array.from({ length: n }, (_, i) => ({ id: String(1000 + i), at: stamp(i) }));
const node = (o: O) => ({
  legacyResourceId: o.id,
  createdAt: o.at,
  phone: null,
  customer: { firstName: "منى", lastName: "س", phone: null },
  shippingAddress: { name: "منى س", phone: "+201001234567", address1: "ش 1", address2: null, city: "ز", province: "ش" },
  totalDiscountsSet: { shopMoney: { amount: "0", currencyCode: "EGP" } },
  shippingLine: { originalPriceSet: { shopMoney: { amount: "40", currencyCode: "EGP" } } },
  lineItems: { pageInfo: { hasNextPage: false }, nodes: [{ title: "x", quantity: 1, originalUnitPriceSet: { shopMoney: { amount: "10", currencyCode: "EGP" } } }] },
});
/** Fake Shopify: oldest first, filters by the created_at lower bound in the request, pages of 50 by cursor. */
function shopify(all: O[]): typeof fetch {
  return (async (_u: string, init: RequestInit) => {
    const v = JSON.parse(String(init.body)).variables as { q: string; after: string | null };
    const from = /'([^']+)'/.exec(v.q)![1];
    const idFloor = Number(/id:>(\d+)/.exec(v.q)?.[1] ?? 0);
    const rows = all.filter((o) => o.at >= from && Number(o.id) > idFloor);
    const start = v.after ? Number(v.after) : 0;
    const slice = rows.slice(start, start + 50);
    const next = start + 50 < rows.length;
    return new Response(JSON.stringify({ data: { orders: { nodes: slice.map(node), pageInfo: { hasNextPage: next, endCursor: next ? String(start + 50) : null } } } }), { status: 200 });
  }) as unknown as typeof fetch;
}
const sec = (i: number) => new Date(Date.UTC(2026, 10, 30, 1, 0, i)).toISOString();

beforeEach(() => {
  db.since = "2026-11-30T00:00:00.000Z";
  db.imported = new Set();
  db.finished = [];
  db.failIngestAt = -1;
  db.planLimitAt = -1;
  db.failFinish = false;
  db.calls = 0;
  db.sinceId = 0;
});

describe("pull sync, plan limit", () => {
  it("the monthly plan limit stops the run as its own status, the cursor stays, and the next run after the limit lifts takes the rest", async () => {
    const f = shopify(mkOrders(120, sec));
    db.planLimitAt = 31;
    const a = await syncShopify("s", f);
    expect(a.status).toBe("plan");
    expect(a.created).toBe(30);
    expect(db.finished.at(-1)).toMatchObject({ status: "plan", since: null });
    expect(db.since).toBe("2026-11-30T00:00:00.000Z");
    db.planLimitAt = -1; // plan renewed or upgraded
    const b = await syncShopify("s", f);
    expect(b.status).toBe("ok");
    expect(db.imported.size).toBe(120);
  });
  it("any other database error stays a plain error", async () => {
    const f = shopify(mkOrders(10, sec));
    db.failIngestAt = 3;
    expect((await syncShopify("s", f)).status).toBe("error");
  });
});

describe("pull sync, whole cycle", () => {
  it("250 orders over two runs: all arrive once, nothing twice, second run continues from the cursor", async () => {
    const f = shopify(mkOrders(250, sec));
    const a = await syncShopify("s", f);
    expect(a).toMatchObject({ status: "ok", created: 200 });
    expect(db.since).toBe(sec(199));
    const b = await syncShopify("s", f);
    expect(b.status).toBe("ok");
    expect(b.created).toBe(50);
    expect(db.imported.size).toBe(250);
    expect(b.duplicate).toBe(0); // the id cursor skips what run one already took
    const c = await syncShopify("s", f);
    expect(c.created).toBe(0);
  });
  it("250 orders that share one second: all arrive over two runs through the id cursor, none twice", async () => {
    const f = shopify(mkOrders(250, () => sec(5)));
    const a = await syncShopify("s", f);
    expect(a).toMatchObject({ status: "ok", created: 200 });
    const b = await syncShopify("s", f);
    expect(b).toMatchObject({ status: "ok", created: 50, duplicate: 0 });
    expect(db.imported.size).toBe(250);
  });
  it("201 orders in one second: 200 first, the last one on the next run", async () => {
    const f = shopify(mkOrders(201, () => sec(7)));
    const a = await syncShopify("s", f);
    expect(a).toMatchObject({ status: "ok", created: 200 });
    const b = await syncShopify("s", f);
    expect(b).toMatchObject({ status: "ok", created: 1, duplicate: 0 });
    expect(db.imported.size).toBe(201);
  });
  it("290 orders in one second (daily cap is 300) with a failure in the middle of run two: nothing lost, nothing twice after the retry", async () => {
    const f = shopify(mkOrders(290, () => sec(9)));
    await syncShopify("s", f);
    db.failIngestAt = db.calls + 20;
    const b = await syncShopify("s", f);
    expect(b.status).toBe("error");
    db.failIngestAt = -1;
    for (let i = 0; i < 4; i++) await syncShopify("s", f);
    expect(db.imported.size).toBe(290);
  });
  it("an insert that fails in the middle stops the run and leaves the cursor where it was; the next run finishes", async () => {
    const f = shopify(mkOrders(120, sec));
    db.failIngestAt = 60;
    const a = await syncShopify("s", f);
    expect(a.status).toBe("error");
    expect(db.since).toBe("2026-11-30T00:00:00.000Z");
    expect(db.imported.size).toBe(59);
    db.failIngestAt = -1;
    const b = await syncShopify("s", f);
    expect(b.status).toBe("ok");
    expect(db.imported.size).toBe(120);
    expect(b.duplicate).toBe(59);
  });
  it("when the cursor update itself fails, the next run re-reads the same orders and ignores the repeats", async () => {
    const f = shopify(mkOrders(30, sec));
    db.failFinish = true;
    await syncShopify("s", f).catch(() => undefined);
    expect(db.since).toBe("2026-11-30T00:00:00.000Z");
    db.failFinish = false;
    const b = await syncShopify("s", f);
    expect(b.duplicate).toBe(30);
    expect(db.imported.size).toBe(30);
    expect(db.since).toBe(sec(29));
  });
  it("a store that hides customer data ends with the pii status stored, and the next good run stores ok again", async () => {
    const lean = (async (_u: string, init: RequestInit) => {
      const q = String(JSON.parse(String(init.body)).query);
      if (q.includes("customer")) return new Response(JSON.stringify({ errors: [{ extensions: { code: "ACCESS_DENIED" } }] }), { status: 200 });
      return new Response(JSON.stringify({ data: { orders: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } }), { status: 200 });
    }) as unknown as typeof fetch;
    const a = await syncShopify("s", lean);
    expect(a.status).toBe("pii");
    expect(db.finished.at(-1)).toMatchObject({ status: "pii" });
    const b = await syncShopify("s", shopify(mkOrders(2, sec)));
    expect(b.status).toBe("ok");
    expect(db.finished.at(-1)?.status).toBe("ok");
  });
  it("a failed finish is returned as an error, not as a clean run", async () => {
    db.failFinish = true;
    const a = await syncShopify("s", shopify(mkOrders(3, sec)));
    expect(a.status).toBe("error");
  });
  it("both cursors move in the SAME finish call, so a failure can never leave the time cursor ahead of the id cursor", async () => {
    const a = await syncShopify("s", shopify(mkOrders(3, sec)));
    expect(a.status).toBe("ok");
    expect(db.sinceId).toBe(1002);
    expect(db.finished.at(-1)).toMatchObject({ status: "ok" });
    db.failFinish = true;
    db.sinceId = 0;
    db.since = "2026-11-30T00:00:00.000Z";
    const b = await syncShopify("s", shopify(mkOrders(3, sec)));
    expect(b.status).toBe("error");
    expect(db.sinceId).toBe(0);
    expect(db.since).toBe("2026-11-30T00:00:00.000Z");
  });
  it("the 300 per day limit stops the run without moving the cursor", async () => {
    const f = shopify(mkOrders(150, sec));
    for (let i = 0; i < 300; i++) db.imported.add("pre" + i);
    const a = await syncShopify("s", f);
    expect(a.status).toBe("limit");
    expect(db.since).toBe("2026-11-30T00:00:00.000Z");
  });
});
