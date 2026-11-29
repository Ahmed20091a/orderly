import { describe, expect, it } from "vitest";
import { orderInputSchema, registerSchema, sellerSettingsSchema } from "@/lib/validation";

const validOrder = {
  customerName: "منى عبد الرحمن",
  customerPhone: "01012345678",
  customerAddress: "القاهرة",
  channel: "whatsapp" as const,
  notes: "",
  paymentMethod: "cash" as const,
  paymentStatus: "unpaid" as const,
  deliveryStatus: "pending" as const,
  items: [{ name: "كوب", quantity: 2, price: 150 }],
};

describe("registerSchema", () => {
  it("accepts a normal signup", () => {
    const result = registerSchema.safeParse({
      storeName: "متجر النور",
      ownerName: "كريم حسن",
      phone: "01012345678",
      email: "ahmed@example.com",
      password: "secret123",
    });
    expect(result.success).toBe(true);
  });

  it("rejects a weak password", () => {
    const result = registerSchema.safeParse({
      storeName: "متجر النور",
      ownerName: "كريم حسن",
      phone: "01012345678",
      email: "ahmed@example.com",
      password: "short",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a malformed email", () => {
    const result = registerSchema.safeParse({
      storeName: "متجر النور",
      ownerName: "كريم حسن",
      phone: "01012345678",
      email: "not-an-email",
      password: "secret123",
    });
    expect(result.success).toBe(false);
  });
});

describe("orderInputSchema", () => {
  it("accepts an order with items", () => {
    expect(orderInputSchema.safeParse(validOrder).success).toBe(true);
  });

  it("rejects an order with no items", () => {
    expect(orderInputSchema.safeParse({ ...validOrder, items: [] }).success).toBe(false);
  });

  it("rejects a negative price or zero quantity", () => {
    const negative = {
      ...validOrder,
      items: [{ name: "كوب", quantity: 1, price: -5 }],
    };
    const zeroQuantity = {
      ...validOrder,
      items: [{ name: "كوب", quantity: 0, price: 10 }],
    };
    expect(orderInputSchema.safeParse(negative).success).toBe(false);
    expect(orderInputSchema.safeParse(zeroQuantity).success).toBe(false);
  });

  it("rejects an unknown order status value", () => {
    const result = orderInputSchema.safeParse({ ...validOrder, paymentStatus: "half" });
    expect(result.success).toBe(false);
  });
});

describe("sellerSettingsSchema", () => {
  it("rejects an unsupported currency", () => {
    const result = sellerSettingsSchema.safeParse({
      storeName: "متجر",
      ownerName: "أحمد",
      phone: "01012345678",
      whatsapp: "",
      currency: "GBP",
    });
    expect(result.success).toBe(false);
  });
});
