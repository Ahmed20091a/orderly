import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildMessage } from "@/lib/mailer";

describe("pages stay honest about what is unproven (round 40)", () => {
  it("no platform connection is shown as tested before a real store test", () => {
    const s = readFileSync("src/app/dashboard/connections/page.tsx", "utf8");
    expect(s).not.toMatch(/tested:\s*true/);
  });
  it("the Shopify card says it is experimental and not tried on a real store, and promises nothing", () => {
    const s = readFileSync("src/components/dashboard/shopify-pull-card.tsx", "utf8");
    expect(s).toContain("لسه ما اتجرّبش على متجر حقيقي");
    expect(s).toContain("مفيش ضمان");
  });
  it("no page promises inbox delivery; the reset pages point to Spam", () => {
    for (const f of ["src/app/forgot-password/page.tsx", "src/components/site/code-step.tsx", "src/components/site/help-widget.tsx"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/(مضمون|بنضمن|أكيد هيوصل)/);
    }
    // the wording now lives in one constant (src/lib/spam-hint.ts); the page must use it and the constant must name Spam
    expect(readFileSync("src/app/forgot-password/page.tsx", "utf8")).toContain("SPAM_HINT");
    expect(readFileSync("src/lib/spam-hint.ts", "utf8")).toContain("Spam");
  });
  it("system mail carries a Date header and the auto-generated marker", () => {
    const m = buildMessage("Orderly <a@example.test>", "b@example.test", "s", "body", "<p>x</p>");
    expect(m).toMatch(/^Date: /m);
    expect(m).toContain("Auto-Submitted: auto-generated");
    expect(m).toContain("Content-Type: text/plain");
  });
});
