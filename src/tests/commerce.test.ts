import "./confirm-helper";
import { describe, expect, it } from "vitest";
import { DEFAULT_STORE_CONFIG, computeQuote, couponExpiryInstant, sanitizeConfig } from "@/lib/pricing";

const cfgWith = (expiresAt: string) =>
  sanitizeConfig({ defaultFee: 0, coupons: [{ code: "EXP", kind: "percent", value: 10, minSubtotal: 0, active: true, expiresAt, maxUses: 5, perPhone: 1 }] });

describe("coupon limits and expiry", () => {
  it("keeps the limits and a valid expiry date, treats a malformed one as already expired", () => {
    const ok = cfgWith("2999-12-31").coupons[0];
    expect(ok).toMatchObject({ maxUses: 5, perPhone: 1, expiresAt: "2999-12-31" });
    expect(cfgWith("tomorrow").coupons[0].expiresAt).toBe("1970-01-01");
    const wild = sanitizeConfig({ coupons: [{ code: "WILD", kind: "fixed", value: 5, maxUses: -4, perPhone: 99999999 } as never] }).coupons[0];
    expect(wild.maxUses).toBe(0);
    expect(wild.perPhone).toBe(1000);
  });
  it("an expired coupon is not applied, a current one is", () => {
    const lines = [{ price: 100, quantity: 1 }];
    expect(computeQuote({ lines, governorate: null, couponCode: "EXP", config: cfgWith("2020-01-01") }).couponState).toBe("invalid");
    expect(computeQuote({ lines, governorate: null, couponCode: "EXP", config: cfgWith("2999-01-01") }).couponState).toBe("applied");
    expect(computeQuote({ lines, governorate: null, couponCode: "EXP", config: DEFAULT_STORE_CONFIG }).couponState).toBe("invalid");
  });
  it("expiry instant is the end of the last day, empty gives none", () => {
    expect(couponExpiryInstant("2026-12-01")).toBe("2026-12-01T23:59:59+02:00");
    expect(couponExpiryInstant("2026-07-01")).toBe("2026-07-01T23:59:59+03:00");
    expect(couponExpiryInstant("")).toBeNull();
  });
});

import { sanitizeConfig as sanitizeForExpiry } from "@/lib/pricing";
import { productSchema, storeSlugSchema } from "@/lib/validation";
describe("round 10 review fixes", () => {
  it("a coupon with an impossible date fails closed", () => {
    const base = { coupons: [{ code: "SALE10", kind: "percent", value: 10, active: true, expiresAt: "2026-02-31" }] };
    const cfg = sanitizeForExpiry(base as never);
    expect(cfg.coupons[0].expiresAt).toBe("1970-01-01");
    const none = sanitizeForExpiry({ coupons: [{ code: "SALE10", kind: "percent", value: 10, active: true, expiresAt: "" }] } as never);
    expect(none.coupons[0].expiresAt).toBe("");
  });
  it("product prices keep two decimals and reserved slugs are refused", () => {
    expect(productSchema.safeParse({ name: "x", price: 10.123, active: true }).success).toBe(false);
    expect(productSchema.safeParse({ name: "x", price: 10.5, active: true }).success).toBe(true);
    expect(storeSlugSchema.safeParse("admin").success).toBe(false);
    expect(storeSlugSchema.safeParse("my-shop").success).toBe(true);
  });
});
