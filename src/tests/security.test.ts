import "./confirm-helper";
import { describe, expect, it } from "vitest";
import { maskCustomerName } from "@/lib/utils";
import { bootstrapTokenSchema, publicIdSchema, uuidSchema } from "@/lib/validation";
import { demoStore } from "@/lib/demo/store";

describe("public tracking privacy", () => {
  it("reduces the customer name to a first name and an initial", () => {
    expect(maskCustomerName("منى عبد الرحمن")).toBe("منى ع.");
    expect(maskCustomerName("سارة")).toBe("سارة");
    expect(maskCustomerName("  أحمد   محمد  ")).toBe("أحمد م.");
  });
});

describe("input guards", () => {
  it("rejects non-uuid order ids", () => {
    expect(uuidSchema.safeParse("1").success).toBe(false);
    expect(uuidSchema.safeParse("'; drop table orders; --").success).toBe(false);
    expect(uuidSchema.safeParse("8f14e45f-ceea-4e8f-9f0b-1f0f4c1c1a11").success).toBe(true);
  });

  it("rejects short or malformed public ids", () => {
    expect(publicIdSchema.safeParse("abc").success).toBe(false);
    expect(publicIdSchema.safeParse("../../etc/passwd").success).toBe(false);
    expect(publicIdSchema.safeParse("7b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e").success).toBe(false);
    expect(publicIdSchema.safeParse("a".repeat(48)).success).toBe(true);
  });

  it("rejects short bootstrap tokens", () => {
    expect(bootstrapTokenSchema.safeParse("123").success).toBe(false);
    expect(bootstrapTokenSchema.safeParse("a".repeat(32)).success).toBe(true);
  });
});

describe("public tracking page payload", () => {
  it("never includes internal notes or seller secrets", () => {
    demoStore.signUp({
      email: `test-${Date.now()}@orderly.app`,
      password: "secret1234",
      storeName: "متجر تجريبي",
      ownerName: "صاحب المتجر",
      phone: "01000000001",
    });
    const order = demoStore.createOrder({
      customerName: "منى عبد الرحمن",
      customerPhone: "01000000000",
      channel: "whatsapp",
      paymentMethod: "cash",
      paymentStatus: "unpaid",
      deliveryStatus: "pending",
      notes: "ملاحظة داخلية سرية",
      items: [{ name: "قميص", quantity: 3, price: 250.77 }],
    });
    expect("order" in order).toBe(true);
    if (!("order" in order)) return;

    const publicOrder = demoStore.publicOrder(order.order.publicId);
    expect(publicOrder).not.toBeNull();
    expect(JSON.stringify(publicOrder)).not.toContain("ملاحظة داخلية سرية");
    expect(Object.keys(publicOrder ?? {})).not.toContain("notes");
    expect(Object.keys(publicOrder ?? {})).not.toContain("customerPhone");
    expect(Object.keys(publicOrder ?? {})).not.toContain("customerAddress");
    expect(Object.keys(publicOrder ?? {})).not.toContain("paymentMethod");
    expect(publicOrder?.customerName).toBe("منى ع.");
    expect(JSON.stringify(publicOrder)).not.toContain("250.77");
    expect(JSON.stringify(publicOrder)).not.toContain("01000000001");
  });

  it("returns nothing for an unknown public id", () => {
    expect(demoStore.publicOrder("does-not-exist-000000")).toBeNull();
  });
});

describe("order edit ownership", () => {
  it("refuses to edit an order that is not the seller's", () => {
    const result = demoStore.updateOrderDetails("00000000-0000-4000-8000-000000000000", {
      customerName: "x",
      customerPhone: "01000000000",
      channel: "whatsapp",
      paymentMethod: "cash",
      paymentStatus: "unpaid",
      deliveryStatus: "pending",
      items: [{ name: "a", quantity: 1, price: 1 }],
    });
    expect("error" in result).toBe(true);
  });
});
