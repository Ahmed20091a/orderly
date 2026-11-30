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
      email: "not an email",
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

import { completeEmail, emailProblem } from "@/lib/email-check";
import { canonicalEmail } from "@/lib/email-canon";
import { customerRegisterSchema as customerSchemaForEmail } from "@/lib/validation";

describe("signup email checks", () => {
  it("flags mistyped provider domains with a suggestion", () => {
    expect(emailProblem("ahmed@gmial.com")).toContain("ahmed@gmail.com");
    expect(emailProblem("a@hotmial.com")).toContain("hotmail.com");
    expect(emailProblem("a@gmail.con")).toContain("gmail.com");
  });
  it("rejects malformed addresses", () => {
    for (const bad of ["a", "a@b", "a@@b.com", "a b@c.com", ".a@c.com", "a..b@c.com", "a@-c.com", "a@c.123", "@c.com"]) expect(emailProblem(bad)).not.toBeNull();
  });
  it("asks for the full address when the domain is missing", () => {
    for (const bare of ["memesnew268", "memesnew268@", "memesnew268@gmail"]) expect(emailProblem(bare)).toContain("name@gmail.com");
    expect(emailProblem("memesnew268@gmail.com")).toBeNull();
  });
  it("a bare username gets @gmail.com, anything with an @ is untouched", () => {
    expect(completeEmail("memesnew268")).toBe("memesnew268@gmail.com");
    expect(completeEmail(" Ali.x ")).toBe("Ali.x@gmail.com");
    expect(completeEmail("a@gmial.com")).toBe("a@gmial.com");
    expect(completeEmail("memesnew286gmail.com")).toBe("memesnew286@gmail.com");
    expect(completeEmail("ali.hotmail.com")).toBe("ali@hotmail.com");
    expect(completeEmail("a@")).toBe("a@");
    const ok = customerSchemaForEmail.safeParse({ name: "اسم طويل", phone: "01012345678", email: "memesnew268", password: "Testpass1234" });
    expect(ok.success && ok.data.email).toBe("memesnew268@gmail.com");
  });
  it("auto-complete never changes an address that already has an @", () => {
    for (const odd of ["a+b@x.co", "A.B@Example.COM", "o'neil@mail.eg", "x_y-z@sub.domain.org", "gmail.com@evil.test", "a@gmail"]) expect(completeEmail(odd)).toBe(odd);
  });
  it("accepts normal addresses", () => {
    for (const ok of ["a@gmail.com", "first.last+tag@example.co.uk", "x_y@my-shop.eg"]) expect(emailProblem(ok)).toBeNull();
  });
  it("the signup schema reports the typo", () => {
    const r = customerSchemaForEmail.safeParse({ name: "اسم طويل", phone: "01012345678", email: "a@gmial.com", password: "Testpass1234" });
    expect(r.success).toBe(false);
  });
  it("canonical key matches the database rules", () => {
    expect(canonicalEmail(" A.l.i+x@Gmail.com ")).toBe("ali@gmail.com");
    expect(canonicalEmail("a.li@example.com")).toBe("a.li@example.com");
  });
});
