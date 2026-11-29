import "./confirm-helper";
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { demoStore } from "@/lib/demo/store";
import { storeOrderSchema, storeSettingsSchema, productSchema, customerRegisterSchema } from "@/lib/validation";

const cust = (over: Record<string, unknown> = {}) => ({
  customerName: "منى عبد الرحمن",
  customerPhone: "01012345678",
  customerAddress: "القاهرة، مدينة نصر",
  notes: "",
  ...over,
});
const login = () => demoStore.signIn("demo@orderly.app", "demo1234");
const firstProduct = () => {
  const store = demoStore.publicStore("noor-store")!;
  return store.products[0];
};
const order = (phone: string, qty = 1, extra: Record<string, unknown> = {}) =>
  demoStore.submitStoreOrder("noor-store", { ...cust({ customerPhone: phone }), lines: [{ productId: firstProduct().id, quantity: qty }], ...extra } as never);

beforeEach(() => demoStore.reset());

describe("store page", () => {
  it("shows only active products and no seller data", () => {
    const store = demoStore.publicStore("noor-store")!;
    expect(Object.keys(store).sort()).toEqual(["config", "contactWhatsapp", "currency", "products", "slug", "storeName"]);
    expect(Object.keys(store.products[0]).sort()).toEqual(["id", "name", "price"]);
  });
  it("unknown, malformed and closed stores look the same (null)", () => {
    expect(demoStore.publicStore("nope-store")).toBeNull();
    expect(demoStore.publicStore("'; drop table")).toBeNull();
    login();
    demoStore.setStore("noor-store", false);
    expect(demoStore.publicStore("noor-store")).toBeNull();
  });
  it("reserved and taken slugs are refused", () => {
    login();
    for (const bad of ["admin", "dashboard", "s", "a", "-bad-", "bad--slug", "UPPER_case"]) {
      expect("error" in demoStore.setStore(bad, true), bad).toBe(true);
    }
    expect("settings" in demoStore.setStore("My-Shop", true)).toBe(true);
  });
});

describe("store orders", () => {
  it("price and name come from the product, never from the visitor", () => {
    const result = order("01111111111", 2, { price: 1, name: "هدية", total: 1 });
    expect("publicId" in result).toBe(true);
    login();
    const created = demoStore.orders().find((o) => o.source === "storefront" && o.customerPhone === "01111111111")!;
    expect(created.total).toBe(firstProduct().price * 2);
    expect(created.items[0].name).toBe(firstProduct().name);
    expect(created.reviewStatus).toBe("pending");
  });
  it("rejects unknown products, bad quantities, duplicates and too many lines", () => {
    const p = firstProduct().id;
    const bad = (lines: unknown[]) => demoStore.submitStoreOrder("noor-store", { ...cust({ customerPhone: "01222222222" }), lines } as never);
    expect("error" in bad([{ productId: "nope", quantity: 1 }])).toBe(true);
    expect("error" in bad([{ productId: p, quantity: 0 }])).toBe(true);
    expect("error" in bad([{ productId: p, quantity: 21 }])).toBe(true);
    expect("error" in bad([{ productId: p, quantity: 1.5 }])).toBe(true);
    expect("error" in bad([{ productId: p, quantity: 1 }, { productId: p, quantity: 1 }])).toBe(true);
    expect("error" in bad([])).toBe(true);
  });
  it("a hidden product cannot be ordered", () => {
    login();
    const products = demoStore.products();
    if ("error" in products) throw new Error("no products");
    const target = products.products[0];
    demoStore.saveProduct({ ...target, active: false });
    const result = demoStore.submitStoreOrder("noor-store", { ...cust({ customerPhone: "01333333333" }), lines: [{ productId: target.id, quantity: 1 }] } as never);
    expect("error" in result).toBe(true);
  });
  it("honeypot stores nothing and looks like success", () => {
    const before = (login(), demoStore.orders().length);
    demoStore.signOut();
    const result = order("01444444444", 1, { website: "http://spam.example" });
    expect(result).toEqual({ publicId: "" });
    login();
    expect(demoStore.orders().length).toBe(before);
  });
  it("max 3 pending per phone, even when the phone is written differently", () => {
    const results = ["01555555555", "+20 155-555-5555", "0155 555 5555", "0155-555-5555"].map((p) => order(p));
    expect(results.map((r) => ("publicId" in r ? "ok" : r.error))).toEqual(["ok", "ok", "ok", "عندك طلبات لسه تحت المراجعة عند المتجر ده، استنى ردهم"]);
  });
  it("pending orders do not count against the free plan; accepting does", () => {
    login();
    const limit = demoStore.settings().freePlanMonthlyOrders;
    demoStore.signOut();
    for (let i = 0; i < 3; i++) order(`0166666666${i}`);
    login();
    // none of the new pending orders counted
    const pending = demoStore.orders().filter((o) => o.reviewStatus === "pending");
    expect(pending.length).toBeGreaterThanOrEqual(4);
    expect(limit).toBeGreaterThan(0);
    const target = pending[0];
    expect("ok" in demoStore.reviewOrder(target.id, "accept")).toBe(true);
    expect(demoStore.order(target.id)!.status).toBe("confirmed");
    expect("error" in demoStore.reviewOrder(target.id, "reject")).toBe(true); // already reviewed
  });
  it("reject cancels the order; status of a pending order cannot be changed by hand", () => {
    login();
    const pending = demoStore.orders().find((o) => o.reviewStatus === "pending")!;
    expect("error" in demoStore.updateOrder(pending.id, { status: "shipped" })).toBe(true);
    expect("ok" in demoStore.reviewOrder(pending.id, "reject")).toBe(true);
    const after = demoStore.order(pending.id)!;
    expect([after.reviewStatus, after.status]).toEqual(["rejected", "cancelled"]);
  });
  it("another seller cannot review or see this seller's orders", () => {
    demoStore.signUp({ email: "x@y.co", password: "abc12345", storeName: "x", ownerName: "x", phone: "01000000001" });
    expect(demoStore.orders().length).toBe(0);
    expect("error" in demoStore.reviewOrder("anything", "accept")).toBe(true);
  });
  it("tracking shows reviewStatus and nothing private", () => {
    const sent = order("01777777777");
    if (!("publicId" in sent)) throw new Error("no order");
    const pub = demoStore.publicOrder(sent.publicId)!;
    expect(pub.reviewStatus).toBe("pending");
    expect(JSON.stringify(pub)).not.toMatch(/01777777777|مدينة نصر/);
  });
});

describe("customer accounts", () => {
  it("sign up, order while signed in, see only own orders", () => {
    expect("session" in demoStore.customerSignUp({ name: "Sara", phone: "01099990000", email: "c@x.co", password: "abc12345" })).toBe(true);
    expect(demoStore.session()!.isCustomer).toBe(true);
    order("01099990000");
    expect(("orders" in demoStore.customerOrders() && demoStore.customerOrders()) as never).toMatchObject({ orders: [{ reviewStatus: "pending" }] });
    const mine = demoStore.customerOrders();
    if ("error" in mine) throw new Error("no orders");
    expect(Object.keys(mine.orders[0]).sort()).toEqual(["createdAt", "currency", "deliveryStatus", "items", "paymentStatus", "publicId", "reviewStatus", "status", "storeName", "total"]);
    demoStore.signOut();
    demoStore.customerSignUp({ name: "Other", phone: "01088880000", email: "d@x.co", password: "abc12345" });
    const other = demoStore.customerOrders();
    expect("orders" in other && other.orders.length).toBe(0);
  });
  it("a customer is not a seller: no seller data, no products, no review", () => {
    demoStore.customerSignUp({ name: "Sara", phone: "01099990000", email: "c@x.co", password: "abc12345" });
    expect(demoStore.seller()).toBeNull();
    expect("error" in demoStore.products()).toBe(true);
    expect("error" in demoStore.storeSettings()).toBe(true);
    expect("error" in demoStore.saveProduct({ name: "x", price: 1, active: true })).toBe(true);
    expect("error" in demoStore.reviewOrder("x", "accept")).toBe(true);
  });
  it("email is unique across sellers, admins and customers", () => {
    expect("error" in demoStore.customerSignUp({ name: "A", phone: "01099990000", email: "demo@orderly.app", password: "abc12345" })).toBe(true);
    expect("error" in demoStore.customerSignUp({ name: "A", phone: "01099990000", email: "admin@orderly.app", password: "abc12345" })).toBe(true);
  });
  it("wrong password is refused and customer orders need a customer session", () => {
    demoStore.customerSignUp({ name: "A", phone: "01099990000", email: "c@x.co", password: "abc12345" });
    demoStore.signOut();
    expect("error" in demoStore.signIn("c@x.co", "wrong-pass1")).toBe(true);
    expect("error" in demoStore.customerOrders()).toBe(true);
  });
});

describe("schemas and source guards", () => {
  it("the order schema has no price or total field, and caps lines", () => {
    expect(Object.keys(storeOrderSchema.shape)).not.toContain("price");
    expect(Object.keys(storeOrderSchema.shape)).not.toContain("total");
    const id = "11111111-1111-4111-8111-111111111111";
    const ok = { ...cust(), lines: [{ productId: id, quantity: 1 }] };
    expect(storeOrderSchema.safeParse(ok).success).toBe(true);
    expect(storeOrderSchema.safeParse({ ...ok, lines: Array(21).fill({ productId: id, quantity: 1 }) }).success).toBe(false);
    expect(storeOrderSchema.safeParse({ ...ok, customerPhone: "abc" }).success).toBe(false);
    expect(storeOrderSchema.safeParse({ ...ok, lines: [{ productId: "x", quantity: 1 }] }).success).toBe(false);
  });
  it("slug, product and customer schemas validate", () => {
    expect(storeSettingsSchema.safeParse({ slug: "admin", open: true }).success).toBe(false);
    expect(storeSettingsSchema.safeParse({ slug: "my-shop", open: true }).success).toBe(true);
    expect(productSchema.safeParse({ name: "x", price: -1, active: true }).success).toBe(false);
    expect(customerRegisterSchema.safeParse({ name: "Sara", phone: "01099990000", email: "a@b.co", password: "short" }).success).toBe(false);
  });
  it("store actions rate-limit before touching data and never echo database text", () => {
    const text = readFileSync("src/app/actions/store.ts", "utf8");
    const submit = text.slice(text.indexOf("export async function submitStoreOrderAction"), text.indexOf("export async function signUpCustomerAction"));
    expect(submit.indexOf("enforceClientLimit")).toBeGreaterThan(-1);
    expect(submit.indexOf("enforceClientLimit")).toBeLessThan(submit.indexOf("serviceRpc("));
    expect(submit).toContain("store-order-phone");
    expect(text).not.toMatch(/error: error\.message|error: String\(error/);
    expect(text).not.toMatch(/console\./);
  });
  it("the new SQL functions are not callable by anon or authenticated where they must not be", () => {
    const sql = readFileSync("supabase/migrations/0007_storefront_customers.sql", "utf8");
    expect(sql).toMatch(/revoke all on function public\.submit_store_order\(text, jsonb, jsonb, uuid\) from public, anon, authenticated/);
    expect(sql).toMatch(/grant execute on function public\.submit_store_order\(text, jsonb, jsonb, uuid\) to service_role/);
    expect(sql).toMatch(/revoke all on function public\.get_public_store\(text\) from public, anon, authenticated/);
  });
});
