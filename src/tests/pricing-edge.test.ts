import { describe, expect, it } from "vitest";
import { computeQuote, sanitizeConfig } from "@/lib/pricing";

const coupon = (over: Record<string, unknown>) => ({ code: "SAVE1", kind: "percent" as "percent" | "fixed", value: 10, minSubtotal: 0, active: true, maxUses: 0, perPhone: 0, expiresAt: "", ...over });
const line = (price: number, quantity: number) => ({ price, quantity });

describe("free-shipping threshold boundary", () => {
  const cfg = sanitizeConfig({ defaultFee: 60, fees: { القاهرة: 40 }, freeAbove: 500 });
  it("exactly at the threshold is free, one piastre under is not", () => {
    expect(computeQuote({ lines: [line(500, 1)], governorate: "القاهرة", config: cfg }).freeShipping).toBe(true);
    const under = computeQuote({ lines: [line(499.99, 1)], governorate: "القاهرة", config: cfg });
    expect(under.freeShipping).toBe(false);
    expect(under.shipping).toBe(40);
    expect(under.freeShippingGap).toBe(0.01);
  });
  it("the threshold is checked after discounts, not before", () => {
    const c = sanitizeConfig({ defaultFee: 60, freeAbove: 500, coupons: [coupon({ value: 10 })] });
    const q = computeQuote({ lines: [line(520, 1)], governorate: "الجيزة", couponCode: "SAVE1", config: c });
    expect(q.total).toBe(468 + 60);
    expect(q.freeShipping).toBe(false);
  });
  it("freeAbove 0 means never free", () => {
    const c = sanitizeConfig({ defaultFee: 25, freeAbove: 0 });
    expect(computeQuote({ lines: [line(100000, 1)], governorate: "الجيزة", config: c }).shipping).toBe(25);
  });
});

describe("coupon kinds and rounding", () => {
  it("percent rounds down to a whole piastre", () => {
    const c = sanitizeConfig({ defaultFee: 0, coupons: [coupon({ value: 15 })] });
    expect(computeQuote({ lines: [line(0.07, 1)], governorate: null, couponCode: "SAVE1", config: c }).couponDiscount).toBe(0.01);
    expect(computeQuote({ lines: [line(33.33, 1)], governorate: null, couponCode: "SAVE1", config: c }).couponDiscount).toBe(4.99);
  });
  it("a percent coupon is capped at 90 by the config, so a typo of 100 cannot give goods away", () => {
    const c = sanitizeConfig({ defaultFee: 30, coupons: [coupon({ value: 100 })] });
    const q = computeQuote({ lines: [line(80, 2)], governorate: "الجيزة", couponCode: "SAVE1", config: c });
    expect(q.discount).toBe(144);
    expect(q.total).toBe(46);
  });
  it("fixed coupon is capped at the subtotal", () => {
    const c = sanitizeConfig({ defaultFee: 0, coupons: [coupon({ kind: "fixed", value: 70 })] });
    expect(computeQuote({ lines: [line(50, 1)], governorate: null, couponCode: "SAVE1", config: c }).total).toBe(0);
  });
  it("minimum is measured after the quantity offer", () => {
    const c = sanitizeConfig({ defaultFee: 0, qtyOffer: { minQty: 2, percent: 50 }, coupons: [coupon({ minSubtotal: 150 })] });
    expect(computeQuote({ lines: [line(100, 2)], governorate: null, couponCode: "SAVE1", config: c }).couponState).toBe("minimum");
  });
  it("an inactive coupon and an expired coupon are invalid, a wrong-case code still works", () => {
    const off = sanitizeConfig({ defaultFee: 0, coupons: [coupon({ active: false })] });
    expect(computeQuote({ lines: [line(100, 1)], governorate: null, couponCode: "SAVE1", config: off }).couponState).toBe("invalid");
    const old = sanitizeConfig({ defaultFee: 0, coupons: [coupon({ expiresAt: "2020-01-01" })] });
    expect(computeQuote({ lines: [line(100, 1)], governorate: null, couponCode: "save1", config: old }).couponState).toBe("invalid");
    const live = sanitizeConfig({ defaultFee: 0, coupons: [coupon({})] });
    expect(computeQuote({ lines: [line(100, 1)], governorate: null, couponCode: "save1", config: live }).couponState).toBe("applied");
  });
  it("quantity offer and coupon stack on the reduced base, never beyond the subtotal", () => {
    const c = sanitizeConfig({ defaultFee: 0, qtyOffer: { minQty: 2, percent: 50 }, coupons: [coupon({ value: 100 })] });
    const q = computeQuote({ lines: [line(100, 2)], governorate: null, couponCode: "SAVE1", config: c });
    expect(q.qtyDiscount).toBe(100);
    expect(q.couponDiscount).toBe(90);
    expect(q.total).toBe(10);
  });
});

describe("invariants under many generated carts (deterministic generator)", () => {
  it("total is never negative, discount never exceeds subtotal, total = subtotal - discount + shipping", () => {
    let seed = 20261130;
    const next = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    for (let i = 0; i < 3000; i++) {
      const cfg = sanitizeConfig({
        defaultFee: Math.floor(next() * 200),
        fees: { القاهرة: Math.floor(next() * 100) },
        freeAbove: next() < 0.5 ? 0 : Math.floor(next() * 2000),
        qtyOffer: next() < 0.5 ? { minQty: 0, percent: 0 } : { minQty: 2 + Math.floor(next() * 4), percent: 1 + Math.floor(next() * 50) },
        coupons: [coupon({ kind: next() < 0.5 ? "percent" : "fixed", value: 1 + Math.floor(next() * 99), minSubtotal: Math.floor(next() * 300) })],
      });
      const lines = Array.from({ length: 1 + Math.floor(next() * 4) }, () => line(Math.round(next() * 100000) / 100, 1 + Math.floor(next() * 20)));
      const q = computeQuote({ lines, governorate: next() < 0.8 ? "القاهرة" : null, couponCode: next() < 0.7 ? "save1" : "", config: cfg });
      const cents = (n: number) => Math.round(n * 100);
      expect(q.total).toBeGreaterThanOrEqual(0);
      expect(q.discount).toBeLessThanOrEqual(q.subtotal);
      expect(cents(q.total)).toBe(cents(q.subtotal) - cents(q.discount) + cents(q.shipping));
      expect(Number.isFinite(q.total)).toBe(true);
    }
  });
});
