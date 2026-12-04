import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hmacBase64Valid, isEasyOrdersStatusEvent, money, parseEasyOrders, parseShopify, parseWoo, sharedSecretValid } from "@/lib/platforms/orders";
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
    const wrongKeyEnv = { GATEWAY_SEAL_KEY: "w".repeat(40) } as unknown as NodeJS.ProcessEnv;
    expect(unseal("platform:shopify", blob, wrongKeyEnv)).toBeNull();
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
  it("does not subtract a WooCommerce coupon twice (line price is already discounted)", () => {
    const o = parseWoo({ id: 9, shipping_total: "0.00", discount_total: "10.00", line_items: [{ name: "حذاء", quantity: 1, price: 90, subtotal: "100.00", total: "90.00" }] });
    expect(o).toMatchObject({ discount: 0, items: [{ price: 90, quantity: 1 }] });
    expect(parseWoo({ id: 9, discount_total: "abc", line_items: [{ name: "x", quantity: 1, price: 1 }] })).toBeNull();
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

  it("reads the EasyOrders order-created example from the official webhook page", () => {
    // shape copied from https://public-api-docs.easy-orders.net/docs/webhooks (values are the documentation's own sample values)
    const sample = {
      id: "2692e31f-27f6-472d-b4cd-c0c1c168511c", store_id: "29bafd4f-5e5a-4faf-8f0f-6c4379eb65ef",
      cost: 730, shipping_cost: 20, total_cost: 750, status: "pending", full_name: "Violet Henson", phone: "01034567890",
      government: "منطقة الرياض", address: "Est est sunt in ven", payment_method: "cod",
      cart_items: [
        { id: "a", product_id: "p1", variant_id: "v1", price: 220, quantity: 1, product: { id: "p1", name: "ترينج شبابي أندر ارمر", price: 220, sku: "S1" }, variant: { id: "v1", price: 220 } },
        { id: "b", product_id: "p2", order_id: "2692e31f-27f6-472d-b4cd-c0c1c168511c", price: 510, quantity: 1, product: { id: "p2", name: "EARBUDS RO5 GAMING", price: 510 } },
      ],
    };
    const o = parseEasyOrders(sample);
    expect(o?.externalId).toBe("2692e31f-27f6-472d-b4cd-c0c1c168511c");
    expect(o?.items).toEqual([{ name: "ترينج شبابي أندر ارمر", quantity: 1, price: 220 }, { name: "EARBUDS RO5 GAMING", quantity: 1, price: 510 }]);
    expect(o?.shipping).toBe(20);
    expect(o?.customer.name).toBe("Violet Henson");
    expect(o?.customer.phone).toBe("01034567890");
    expect(o?.customer.address).toContain("Est est sunt in ven");
  });
  it("treats an EasyOrders status change as a skipped event, not an order", () => {
    const status = { event_type: "order-status-update", order_id: "2692e31f-27f6-472d-b4cd-c0c1c168511c", old_status: "pending", new_status: "paid", payment_ref_id: "TX1234567890" };
    expect(isEasyOrdersStatusEvent(status)).toBe(true);
    expect(parseEasyOrders(status)).toBeNull();
    expect(isEasyOrdersStatusEvent({ id: "x", cart_items: [] })).toBe(false);
    expect(isEasyOrdersStatusEvent(null)).toBe(false);
  });
});
