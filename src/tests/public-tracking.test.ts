import "./confirm-helper";
import { describe, expect, it } from "vitest";
import fields from "@/lib/public-order-fields.json";
import { PUBLIC_ITEM_KEYS, PUBLIC_ORDER_KEYS, toPublicOrder } from "@/lib/public-order";
import { demoStore } from "@/lib/demo/store";

const SENSITIVE = ["notes", "customerPhone", "customerAddress", "paymentMethod", "sellerId", "seller_id", "email", "id", "price", "customer_phone", "customer_address"];

describe("public tracking contract", () => {
  it("allowlist file and module agree, and contain no sensitive key", () => {
    expect([...PUBLIC_ORDER_KEYS]).toEqual(fields.top);
    expect([...PUBLIC_ITEM_KEYS]).toEqual(fields.item);
    for (const key of SENSITIVE) {
      expect(fields.top).not.toContain(key);
      expect(fields.item).not.toContain(key);
    }
  });

  it("toPublicOrder drops every key that is not allowlisted, at both levels", () => {
    const leaky = {
      publicId: "a".repeat(48), storeName: "s", storePhone: null, customerName: "منى ع.", status: "new",
      reviewStatus: "pending", deliveryStatus: "pending", paymentStatus: "unpaid", total: "10", currency: "EGP", createdAt: "x", updatedAt: "y",
      items: [{ name: "n", quantity: 1, price: 99, internalSku: "S-1" }],
      notes: "secret note", customerPhone: "0100", customerAddress: "street", paymentMethod: "cash", sellerId: "s1", email: "a@b.c", id: "uuid",
    };
    const out = toPublicOrder(leaky)!;
    expect(Object.keys(out).sort()).toEqual([...fields.top].sort());
    expect(Object.keys(out.items[0]).sort()).toEqual([...fields.item].sort());
    const text = JSON.stringify(out);
    for (const secret of ["secret note", "0100", "street", "a@b.c", "uuid", "S-1", "99"]) expect(text).not.toContain(`"${secret}"`);
    expect(text).not.toContain("secret note");
    expect(out.total).toBe(10);
  });

  it("toPublicOrder returns null for non-objects", () => {
    for (const bad of [null, undefined, "x", 5]) expect(toPublicOrder(bad)).toBeNull();
  });

  it("an empty or non-string contact becomes null", () => {
    expect(toPublicOrder({ storePhone: "", items: [] })!.storePhone).toBeNull();
    expect(toPublicOrder({ storePhone: 5, items: [] })!.storePhone).toBeNull();
  });
});

describe("demo store follows the same contract", () => {
  function makeOrder(contact: boolean) {
    demoStore.signUp({ email: `p-${Math.random()}@orderly.app`, password: "secret1234", storeName: "متجر خصوصية", ownerName: "صاحب", phone: "01000000077" });
    demoStore.updateSeller({ storeName: "متجر خصوصية", ownerName: "صاحب", phone: "01000000077", whatsapp: "01000000077", currency: "EGP", showContactOnTracking: contact });
    const created = demoStore.createOrder({
      customerName: "منى عبد الرحمن", customerPhone: "01099999999", customerAddress: "شارع سري 5", channel: "whatsapp",
      paymentMethod: "instapay", paymentStatus: "unpaid", deliveryStatus: "pending", notes: "ملاحظة داخلية",
      items: [{ name: "قميص", quantity: 2, price: 321.45 }],
    });
    if (!("order" in created) || !created.order) throw new Error("order not created");
    return demoStore.publicOrder(created.order.publicId)!;
  }

  it("exposes exactly the allowlist, hides contact by default, hides every sentinel", () => {
    const view = makeOrder(false);
    expect(Object.keys(view).sort()).toEqual([...fields.top].sort());
    expect(view.storePhone).toBeNull();
    const text = JSON.stringify(view);
    for (const secret of ["01099999999", "شارع سري", "ملاحظة داخلية", "instapay", "321.45", "01000000077"]) expect(text).not.toContain(secret);
  });

  it("shows the seller's contact only after the opt-in", () => {
    expect(makeOrder(true).storePhone).toBe("01000000077");
  });
});
