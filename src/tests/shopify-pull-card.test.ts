import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// The pull card is the only place a seller sees what a sync did, so its wording is guarded as source:
// the skipped count is shown with its reason, "pii" has its own label, and imported orders are not
// presented as payment-checked.
const card = readFileSync("src/components/dashboard/shopify-pull-card.tsx", "utf8");

describe("shopify pull card wording", () => {
  it("tells the seller how many orders were skipped and why", () => {
    expect(card).toContain("r.data.skipped");
    expect(card).toContain("مااتسحبش لأن بياناته ناقصة");
  });
  it("has a distinct label for the pii status, not folded into auth", () => {
    expect(card).toMatch(/pii:\s*"/);
  });
  it("says imported orders start as new/unpaid and payment is never verified with Shopify", () => {
    expect(card).toContain("مش بيتحقق من الدفع مع Shopify");
  });
});
