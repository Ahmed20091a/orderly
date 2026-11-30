import { describe, expect, it } from "vitest";
import { buildDashboardStats } from "@/lib/reports";
import type { Order } from "@/lib/types";

const o = (over: Partial<Order>): Order => ({ id: "x", status: "new", paymentStatus: "unpaid", reviewStatus: "accepted", total: 100, createdAt: "2026-11-10T10:00:00Z", ...over }) as unknown as Order;

describe("dashboard top cards", () => {
  const month = new Date("2026-11-01T00:00:00Z");
  it("does not count cancelled, returned, refunded or not-yet-accepted orders as sales", () => {
    const s = buildDashboardStats(
      [o({ status: "delivered", total: 200 }), o({ paymentStatus: "paid", total: 50.5 }), o({ status: "cancelled", paymentStatus: "paid", total: 999 }), o({ status: "returned", total: 999 }), o({ paymentStatus: "refunded", total: 999 }), o({ reviewStatus: "pending", paymentStatus: "paid", total: 999 })],
      month,
    );
    expect(s.revenue).toBe(250.5);
  });
  it("new counts only accepted orders awaiting confirmation", () => {
    const s = buildDashboardStats([o({}), o({ reviewStatus: "pending" }), o({ reviewStatus: "rejected" }), o({ status: "confirmed" })], month);
    expect(s.fresh).toBe(1);
    expect(s.total).toBe(4);
  });
});
