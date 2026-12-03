import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("footer About and weekly copy reminder", () => {
  const footer = readFileSync("src/components/site/footer.tsx", "utf8");
  const emailLink = readFileSync("src/components/site/email-link.tsx", "utf8");
  const orders = readFileSync("src/app/dashboard/orders/page.tsx", "utf8");
  it("footer states early version, own-data, direct payment, contact and the owner name", () => {
    expect(footer).toContain("تطوير مستمر");
    expect(footer).toContain("مش بتستلم أي فلوس");
    expect(footer).toContain('email="orderlyeg.app@gmail.com"');
    expect(footer).toContain("أحمد عيد");
  });
  it("email link opens Gmail compose in a new tab with a mailto fallback", () => {
    expect(emailLink).toContain("mail.google.com/mail/?view=cm&fs=1&to=");
    expect(emailLink).toContain("href={`mailto:${email}`}");
    expect(emailLink).toContain('target="_blank"');
    expect(emailLink).toContain('rel="noopener noreferrer"');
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
