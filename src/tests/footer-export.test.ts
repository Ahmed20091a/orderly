import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("footer About and weekly copy reminder", () => {
  const footer = readFileSync("src/components/site/footer.tsx", "utf8");
  const orders = readFileSync("src/app/dashboard/orders/page.tsx", "utf8");
  it("footer states early version, own-data, direct payment, contact and the owner name", () => {
    expect(footer).toContain("نسخة تجريبية");
    expect(footer).toContain("مش بتستلم أي فلوس");
    expect(footer).toContain("mailto:orderlyeg.app@gmail.com");
    expect(footer).toContain("أحمد عيد");
  });
  it("invents no company or registration data", () => {
    expect(footer).not.toMatch(/سجل تجاري|رقم ضريبي|شركة/);
  });
  it("reminder keeps the date on the device only and exports every order", () => {
    expect(orders).toContain('"orderly.export.last"');
    expect(orders).toContain("downloadCsv(orders,");
    expect(orders).toContain("(copyDays ?? 0) >= 7");
  });
});
