import { describe, expect, it } from "vitest";
import { digestMail, digestText } from "@/lib/owner-notify";

const base = { new_sellers: 0, new_customers: 0, orders: 0, orders_value: 0, payments_paid: 0, payment_problems: 0, total_sellers: 1, total_orders: 0 };

describe("daily digest mail budget warning", () => {
  it("is silent below 80% of the Brevo daily cap or when the DB does not report it", () => {
    expect(digestText({ ...base, mail_counted: 239 })).not.toContain("حد الإيميل");
    expect(digestText(base)).not.toContain("حد الإيميل");
    expect(digestMail({ ...base, mail_counted: 10 }).text).not.toContain("حد الإيميل");
  });
  it("warns from 240 of 300", () => {
    expect(digestText({ ...base, mail_counted: 240 })).toContain("240 من 300");
    expect(digestMail({ ...base, mail_counted: 280 }).text).toContain("حد الإيميل");
  });
});
