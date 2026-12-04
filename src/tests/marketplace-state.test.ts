import { describe, expect, it } from "vitest";
import { isMarketplaceEmpty } from "@/lib/marketplace-state";

const base = { storesCount: 0, productsCount: 0, filtering: false, error: "" };

describe("isMarketplaceEmpty", () => {
  it("both lists loaded and empty, no error: shows the empty state", () => {
    expect(isMarketplaceEmpty(base)).toBe(true);
  });
  it("stores empty but products fetch failed: NOT the empty state (F-2)", () => {
    expect(isMarketplaceEmpty({ ...base, error: "تعذر تحميل المنتجات" })).toBe(false);
  });
  it("stores fetch failed with products empty: NOT the empty state", () => {
    expect(isMarketplaceEmpty({ ...base, error: "تعذر تحميل المتاجر" })).toBe(false);
  });
  it("still loading: not empty", () => {
    expect(isMarketplaceEmpty({ ...base, storesCount: null })).toBe(false);
    expect(isMarketplaceEmpty({ ...base, productsCount: null })).toBe(false);
  });
  it("searching: not the empty state", () => {
    expect(isMarketplaceEmpty({ ...base, filtering: true })).toBe(false);
  });
  it("any store or product present: not empty", () => {
    expect(isMarketplaceEmpty({ ...base, storesCount: 1 })).toBe(false);
    expect(isMarketplaceEmpty({ ...base, productsCount: 2 })).toBe(false);
  });
});
