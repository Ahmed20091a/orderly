import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hmacBase64Valid, money, parseEasyOrders, parseShopify, parseWoo, sharedSecretValid } from "@/lib/platforms/orders";
import { seal, unseal } from "@/lib/gateways/seal";

const env = { GATEWAY_SEAL_KEY: "k".repeat(40) } as unknown as NodeJS.ProcessEnv;
const sign = (raw: string, secret: string) => createHmac("sha256", secret).update(raw).digest("base64");

describe("platform signatures", () => {
  const raw = JSON.stringify({ id: 1 });
  it("accepts the right HMAC and refuses everything else", () => {
    expect(hmacBase64Valid(raw, sign(raw, "s3cret-value"), "s3cret-value")).toBe(true);
    expect(hmacBase64Valid(raw, sign(raw, "other-secret"), "s3cret-value")).toBe(false);
    expect(hmacBase64Valid(raw + " ", sign(raw, "s3cret-value"), "s3cret-value")).toBe(false);
    expect(hmacBase64Valid(raw, null, "s3cret-value")).toBe(false);
    expect(hmacBase64Valid(raw, "", "s3cret-value")).toBe(false);
    expect(hmacBase64Valid(raw, sign(raw, ""), "")).toBe(false);
  });
  it("compares the EasyOrders shared secret exactly", () => {
    expect(sharedSecretValid("abc12345", "abc12345")).toBe(true);
    expect(sharedSecretValid("abc12346", "abc12345")).toBe(false);
    expect(sharedSecretValid(null, "abc12345")).toBe(false);
    expect(sharedSecretValid("x", "")).toBe(false);
  });
  it("seals a merchant secret with its own context and refuses another one", () => {
    const blob = seal("platform:shopify", { secret: "abc" }, env) as string;
    expect(unseal("platform:shopify", blob, env)).toEqual({ secret: "abc" });
    expect(unseal("platform:woocommerce", blob, env)).toBeNull();
    expect(unseal("paymob", blob, env)).toBeNull();
    expect(blob).not.toContain("abc");
  });
});

describe("money", () => {
  it("takes plain amounts only", () => {
    expect(money("150.50")).toBe(150.5);
    expect(money(20)).toBe(20);
    for (const bad of ["-1", "1e3", "NaN", "", "1,5", "abc", null, undefined, {}, "99999999999"]) expect(money(bad)).toBeNull();
  });
});

describe("order parsing", () => {
  it("reads a Shopify order", () => {
    const o = parseShopify({
      id: 820982911946154508,
      shipping_address: { name: "منى علي", phone: "+201012345678", address1: "شارع 1", city: "القاهرة" },
      line_items: [{ title: "قميص", quantity: 2, price: "150.00" }],
      shipping_lines: [{ price: "30.00" }],
      total_discounts: "10.00",
    });
    expect(o).toMatchObject({ customer: { name: "منى علي", phone: "+201012345678" }, shipping: 30, discount: 10, items: [{ name: "قميص", quantity: 2, price: 150 }] });
  });
  it("reads a WooCommerce order", () => {
    const o = parseWoo({ id: 727, shipping_total: "20.00", discount_total: "0.00", billing: { first_name: "منى", last_name: "علي", phone: "01012345678", address_1: "شارع 1", city: "طنطا" }, line_items: [{ name: "حذاء", quantity: 1, price: 300 }] });
    expect(o).toMatchObject({ externalId: "727", shipping: 20, discount: 0, items: [{ name: "حذاء", quantity: 1, price: 300 }] });
  });
  it("refuses broken or hostile bodies instead of guessing", () => {
    expect(parseShopify(null)).toBeNull();
    expect(parseShopify({ id: 1, line_items: [] })).toBeNull();
    expect(parseShopify({ id: 1, line_items: [{ title: "a", quantity: 1.5, price: "1" }] })).toBeNull();
    expect(parseShopify({ id: 1, line_items: [{ title: "a", quantity: 1, price: "-5" }] })).toBeNull();
    expect(parseWoo({ id: 1, line_items: [{ name: "a", quantity: 1, price: "1e9" }] })).toBeNull();
    expect(parseEasyOrders({ id: "x", cart_items: [] })).toBeNull();
    expect(parseEasyOrders([])).toBeNull();
  });
  it("flattens control characters in names", () => {
    const o = parseWoo({ id: 5, billing: { first_name: "a\nb" }, line_items: [{ name: "x\u0000y", quantity: 1, price: 1 }] });
    expect(o?.items[0].name).toBe("x y");
    expect(o?.customer.name).toBe("a b");
  });
});
