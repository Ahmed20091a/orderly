import "./confirm-helper";
import { beforeEach, describe, expect, it } from "vitest";
import { demoStore } from "@/lib/demo/store";
import { DEFAULT_STORE_CONFIG, computeQuote, sanitizeConfig, toPublicConfig } from "@/lib/pricing";
import { buildProfitReport, ordersToCsv } from "@/lib/reports";
import { supportWhatsappLink, whatsappDigits } from "@/lib/support-link";
import { THEME_COOKIE, parseTheme } from "@/lib/theme";

const cfg = sanitizeConfig({
  defaultFee: 60,
  fees: { القاهرة: 40 },
  freeAbove: 1000,
  qtyOffer: { minQty: 3, percent: 10 },
  coupons: [{ code: "save10", kind: "percent", value: 10, minSubtotal: 300, active: true, maxUses: 0, perPhone: 0, expiresAt: "" }],
});

describe("pricing", () => {
  it("uses the governorate price, else the default", () => {
    expect(computeQuote({ lines: [{ price: 100, quantity: 1 }], governorate: "القاهرة", config: cfg }).shipping).toBe(40);
    expect(computeQuote({ lines: [{ price: 100, quantity: 1 }], governorate: "أسوان", config: cfg }).shipping).toBe(60);
  });
  it("no governorate means no delivery price yet", () => {
    expect(computeQuote({ lines: [{ price: 100, quantity: 1 }], governorate: null, config: cfg }).shipping).toBe(0);
  });
  it("free delivery from the threshold, and reports the gap below it", () => {
    const low = computeQuote({ lines: [{ price: 400, quantity: 1 }], governorate: "القاهرة", config: cfg });
    expect(low.freeShipping).toBe(false);
    expect(low.freeShippingGap).toBe(600);
    const high = computeQuote({ lines: [{ price: 500, quantity: 2 }], governorate: "القاهرة", config: cfg });
    expect(high.freeShipping).toBe(true);
    expect(high.shipping).toBe(0);
  });
  it("quantity offer applies from the minimum quantity only", () => {
    expect(computeQuote({ lines: [{ price: 100, quantity: 2 }], governorate: null, config: cfg }).qtyDiscount).toBe(0);
    expect(computeQuote({ lines: [{ price: 100, quantity: 3 }], governorate: null, config: cfg }).qtyDiscount).toBe(30);
  });
  it("coupon: case-insensitive, minimum enforced, unknown code refused", () => {
    const ok = computeQuote({ lines: [{ price: 400, quantity: 1 }], governorate: null, couponCode: " Save10 ", config: cfg });
    expect(ok.couponState).toBe("applied");
    expect(ok.couponDiscount).toBe(40);
    expect(computeQuote({ lines: [{ price: 100, quantity: 1 }], governorate: null, couponCode: "SAVE10", config: cfg }).couponState).toBe("minimum");
    expect(computeQuote({ lines: [{ price: 400, quantity: 1 }], governorate: null, couponCode: "NOPE", config: cfg }).couponState).toBe("invalid");
  });
  it("a fixed coupon can never push the total below zero", () => {
    const c = sanitizeConfig({ defaultFee: 0, coupons: [{ code: "BIG", kind: "fixed", value: 5000, minSubtotal: 0, active: true, maxUses: 0, perPhone: 0, expiresAt: "" }] });
    const q = computeQuote({ lines: [{ price: 100, quantity: 1 }], governorate: null, couponCode: "BIG", config: c });
    expect(q.total).toBe(0);
    expect(q.discount).toBe(100);
  });
  it("money stays exact in cents", () => {
    const q = computeQuote({ lines: [{ price: 0.1, quantity: 3 }, { price: 0.2, quantity: 1 }], governorate: null, config: DEFAULT_STORE_CONFIG });
    expect(q.subtotal).toBe(0.5);
  });
  it("sanitizeConfig drops bad coupons, unknown governorates and out-of-range numbers", () => {
    const c = sanitizeConfig({
      defaultFee: -5,
      fees: { نيويورك: 10, القاهرة: 99999999 },
      coupons: [
        { code: "a", kind: "percent", value: 10, minSubtotal: 0, active: true, maxUses: 0, perPhone: 0, expiresAt: "" },
        { code: "OK_1", kind: "percent", value: 500, minSubtotal: 0, active: true, maxUses: 0, perPhone: 0, expiresAt: "" },
        { code: "OK_1", kind: "fixed", value: 5, minSubtotal: 0, active: true, maxUses: 0, perPhone: 0, expiresAt: "" },
      ],
      payOptions: ["cash", "bitcoin" as never],
    });
    expect(c.defaultFee).toBe(0);
    expect(Object.keys(c.fees)).toEqual(["القاهرة"]);
    expect(c.fees["القاهرة"]).toBe(0);
    expect(c.coupons).toHaveLength(1);
    expect(c.coupons[0].value).toBe(90);
    expect(c.payOptions).toEqual(["cash"]);
  });
  it("the public config never contains coupon codes", () => {
    const json = JSON.stringify(toPublicConfig(cfg));
    expect(json).not.toContain("SAVE10");
    expect(toPublicConfig(cfg).hasCoupons).toBe(true);
  });
});

describe("store orders with delivery and discounts", () => {
  beforeEach(() => demoStore.reset());
  const lines = () => {
    const store = demoStore.publicStore("noor-store")!;
    return [{ productId: store.products[0].id, quantity: 1 }];
  };
  const base = { customerName: "سارة", customerPhone: "01011112222", customerAddress: "شارع النيل 5", notes: "" };

  it("total comes from the server: price, delivery and coupon, ignoring anything the visitor sends", () => {
    const res = demoStore.submitStoreOrder("noor-store", { ...base, lines: lines(), governorate: "القاهرة", couponCode: "WELCOME10", paymentMethod: "cash" });
    expect("publicId" in res).toBe(true);
    const seller = demoStore.signIn("demo@orderly.app", "demo1234");
    expect("error" in seller).toBe(false);
    const order = demoStore.orders({}).find((o) => o.source === "storefront")!;
    expect(order.items[0].price).toBe(320);
    expect(order.discount).toBe(32);
    expect(order.shippingFee).toBe(45);
    expect(order.total).toBe(333);
    expect(order.couponCode).toBe("WELCOME10");
  });
  it("refuses an invalid coupon, an unknown governorate and a payment method the store does not offer", () => {
    expect("error" in demoStore.submitStoreOrder("noor-store", { ...base, lines: lines(), governorate: "القاهرة", couponCode: "FAKE" })).toBe(true);
    expect("error" in demoStore.submitStoreOrder("noor-store", { ...base, lines: lines(), governorate: "Mars" })).toBe(true);
    expect("error" in demoStore.submitStoreOrder("noor-store", { ...base, lines: lines(), governorate: "القاهرة", paymentMethod: "vodafone_cash" })).toBe(true);
  });
  it("quote endpoint matches what the order will cost", () => {
    const q = demoStore.quoteStoreOrder("noor-store", lines(), "القاهرة", "welcome10");
    expect("quote" in q && q.quote.total).toBe(333);
  });
  it("abandoned checkout is stored once per phone, validated, and removed when the order is placed", () => {
    demoStore.captureLead("noor-store", { name: "سارة", phone: "01011112222", lines: lines() });
    demoStore.captureLead("noor-store", { name: "سارة", phone: "01011112222", lines: lines() });
    demoStore.captureLead("noor-store", { name: "x", phone: "abc", lines: lines() });
    demoStore.captureLead("noor-store", { name: "y", phone: "01022223333", lines: [{ productId: "nope", quantity: 1 }] });
    demoStore.signIn("demo@orderly.app", "demo1234");
    const first = demoStore.listLeads();
    expect("leads" in first && first.leads).toHaveLength(1);
    demoStore.signOut();
    demoStore.submitStoreOrder("noor-store", { ...base, lines: lines(), governorate: "القاهرة" });
    demoStore.signIn("demo@orderly.app", "demo1234");
    const after = demoStore.listLeads();
    expect("leads" in after && after.leads).toHaveLength(0);
  });
  it("seller tools need a seller session", () => {
    demoStore.signOut();
    expect("error" in demoStore.getStoreConfig()).toBe(true);
    expect("error" in demoStore.listLeads()).toBe(true);
    expect("error" in demoStore.saveStoreConfig(DEFAULT_STORE_CONFIG)).toBe(true);
  });
  it("another seller never sees this store's leads", () => {
    demoStore.captureLead("noor-store", { name: "سارة", phone: "01011112222", lines: lines() });
    const other = demoStore.signUp({ email: "other@x.com", password: "Passw0rd!x", storeName: "متجر تاني", ownerName: "علي", phone: "01055556666" });
    expect("error" in other).toBe(false);
    const mine = demoStore.listLeads();
    expect("leads" in mine && mine.leads).toHaveLength(0);
  });
});

describe("reports", () => {
  it("profit uses delivered orders, costs and returned shipping", () => {
    demoStore.reset();
    demoStore.signIn("demo@orderly.app", "demo1234");
    const orders = demoStore.orders({});
    const p = demoStore.products();
    const report = buildProfitReport(orders, "products" in p ? p.products : []);
    expect(report.net).toBeCloseTo(report.revenue - report.cost - report.returnedShipping, 2);
    expect(report.returnRate).toBeGreaterThanOrEqual(0);
  });
  it("csv neutralises spreadsheet formulas and quotes cells", () => {
    demoStore.reset();
    demoStore.signIn("demo@orderly.app", "demo1234");
    const order = { ...demoStore.orders({})[0], customerName: '=HYPERLINK("http://x")', notes: null };
    const csv = ordersToCsv([order]);
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv.startsWith("\uFEFF")).toBe(true);
  });
});

describe("support link and theme", () => {
  it("normalises Egyptian numbers and rejects junk", () => {
    expect(whatsappDigits("01012345678")).toBe("201012345678");
    expect(whatsappDigits("+20 101 234 5678")).toBe("201012345678");
    expect(whatsappDigits("abc")).toBeNull();
    expect(supportWhatsappLink("", "hi")).toBeNull();
    expect(supportWhatsappLink("01012345678", "مرحبا")).toMatch(/^https:\/\/wa\.me\/201012345678\?text=/);
  });
  it("theme cookie only accepts dark, everything else is light", () => {
    expect(THEME_COOKIE).toBe("orderly-theme");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("<script>")).toBe("light");
    expect(parseTheme(undefined)).toBe("light");
  });
});
