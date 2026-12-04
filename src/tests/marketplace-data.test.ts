import { beforeEach, describe, expect, it, vi } from "vitest";

// The two public RPCs, faked so a failure can be a returned error or a throw, like the real helper can.
const state: { stores: { data: unknown; error: { message: string } | null }; products: { data: unknown; error: { message: string } | null }; throws: string | null } = {
  stores: { data: [], error: null },
  products: { data: [], error: null },
  throws: null,
};

vi.mock("@/lib/supabase/server", () => ({
  serviceRpc: async (name: string) => {
    if (state.throws === name) throw new Error("network down");
    return name === "list_open_stores" ? state.stores : state.products;
  },
}));

// unstable_cache is a Next runtime concern; here it is the plain function it wraps.
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));

const { loadMarketplace, mapOpenProducts, mapOpenStores } = await import("@/lib/marketplace-data");

beforeEach(() => {
  state.stores = { data: [], error: null };
  state.products = { data: [], error: null };
  state.throws = null;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("marketplace mappers", () => {
  it("keeps only rows with a slug and a name", () => {
    expect(mapOpenStores([{ slug: "s1", storeName: "متجر" }, { slug: 5 }, { storeName: "x" }, null])).toEqual([{ slug: "s1", storeName: "متجر" }]);
  });

  it("drops a product with a non-finite price and defaults the currency to EGP", () => {
    const rows = [
      { name: "قلم", storeSlug: "s1", storeName: "متجر", price: 12.5 },
      { name: "بلا سعر", storeSlug: "s1", storeName: "متجر", price: "abc" },
      { name: "سالب", storeSlug: "s1", storeName: "متجر", price: Number.POSITIVE_INFINITY },
    ];
    expect(mapOpenProducts(rows)).toEqual([{ name: "قلم", price: 12.5, currency: "EGP", storeSlug: "s1", storeName: "متجر" }]);
  });

  it("returns null, not an empty list, when the payload is not an array", () => {
    expect(mapOpenStores(null)).toBeNull();
    expect(mapOpenProducts({ rows: [] })).toBeNull();
  });
});

describe("loadMarketplace", () => {
  it("returns the two lists when both reads succeed", async () => {
    state.stores = { data: [{ slug: "s1", storeName: "متجر" }], error: null };
    state.products = { data: [{ name: "قلم", storeSlug: "s1", storeName: "متجر", price: 5 }], error: null };
    await expect(loadMarketplace()).resolves.toEqual({
      stores: [{ slug: "s1", storeName: "متجر" }],
      products: [{ name: "قلم", price: 5, currency: "EGP", storeSlug: "s1", storeName: "متجر" }],
    });
  });

  it("returns null for a half that errored, so the client fetches and can show the error", async () => {
    state.stores = { data: null, error: { message: "db down" } };
    state.products = { data: [{ name: "قلم", storeSlug: "s1", storeName: "متجر", price: 5 }], error: null };
    const out = await loadMarketplace();
    expect(out.stores).toBeNull();
    expect(out.products).toHaveLength(1);
  });

  it("returns null for a half that threw instead of returning an error", async () => {
    state.throws = "list_open_products";
    const out = await loadMarketplace();
    expect(out.products).toBeNull();
    expect(out.stores).toEqual([]);
  });
});
