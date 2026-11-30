import { describe, it, expect } from "vitest";
import { validateCountUpParams, calculateCountUpValue } from "@/lib/count-up-math";

describe("CountUp Math & Regression Unit Tests", () => {
  it("validates and normalizes zero or negative duration", () => {
    const res1 = validateCountUpParams(100, 0);
    expect(res1.safeDuration).toBe(900);

    const res2 = validateCountUpParams(100, -500);
    expect(res2.safeDuration).toBe(900);
  });

  it("handles invalid values like NaN, Infinity, and non-finite numbers", () => {
    const resNaN = validateCountUpParams(NaN, 500);
    expect(resNaN.safeValue).toBe(0);

    const resInf = validateCountUpParams(Infinity, 500);
    expect(resInf.safeValue).toBe(0);
  });

  it("calculates eased intermediate values correctly for integers and decimals", () => {
    const valStart = calculateCountUpValue(0, 100, 0.0, true);
    expect(valStart).toBe(0);

    const valEnd = calculateCountUpValue(0, 100, 1.0, true);
    expect(valEnd).toBe(100);

    const valDecimal = calculateCountUpValue(0, 50.555, 1.0, false);
    expect(valDecimal).toBe(50.56);
  });
});
