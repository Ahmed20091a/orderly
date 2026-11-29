import "./confirm-helper";
import { beforeEach, describe, expect, it } from "vitest";
import { demoStore } from "@/lib/demo/store";

const signup = {
  email: "seller@example.com",
  password: "secret123",
  storeName: "متجر تجريبي",
  ownerName: "أحمد",
  phone: "01012345678",
};

const order = {
  customerName: "عميل",
  customerPhone: "01111111111",
  customerAddress: "",
  channel: "whatsapp" as const,
  notes: "",
  paymentMethod: "cash" as const,
  paymentStatus: "unpaid" as const,
  deliveryStatus: "pending" as const,
  items: [{ name: "صنف", quantity: 2, price: 100 }],
};

describe("demo store", () => {
  beforeEach(() => {
    demoStore.reset();
    demoStore.signOut();
  });

  it("creates an account and keeps the session", () => {
    const result = demoStore.signUp(signup);
    expect("session" in result).toBe(true);
    expect(demoStore.session()?.email).toBe("seller@example.com");
  });

  it("rejects a duplicate email", () => {
    demoStore.signUp(signup);
    const second = demoStore.signUp(signup);
    expect("error" in second).toBe(true);
  });

  it("scopes orders to their owner", () => {
    demoStore.signUp(signup);
    const created = demoStore.createOrder(order);
    expect("order" in created).toBe(true);
    if (!("order" in created)) return;

    const mine = demoStore.orders();
    expect(mine).toHaveLength(1);

    demoStore.signUp({ ...signup, email: "other@example.com" });
    expect(demoStore.orders()).toHaveLength(0);
    expect(demoStore.order(created.order.id)).toBeNull();
  });

  it("computes the total from items, not from the client", () => {
    demoStore.signUp(signup);
    const created = demoStore.createOrder(order);
    if (!("order" in created)) throw new Error("order not created");
    expect(created.order.total).toBe(200);
  });

  it("gives every order a long random public id", () => {
    demoStore.signUp(signup);
    const first = demoStore.createOrder(order);
    const second = demoStore.createOrder(order);
    if (!("order" in first) || !("order" in second)) throw new Error("orders not created");
    expect(first.order.publicId).toMatch(/^[a-f0-9]{48}$/);
    expect(first.order.publicId).not.toBe(second.order.publicId);
  });

  it("blocks a suspended seller from creating orders", () => {
    demoStore.signUp(signup);
    const seller = demoStore.seller();
    if (!seller) throw new Error("no seller");
    // suspend through the admin flow
    demoStore.signIn("admin@orderly.app", "admin1234");
    demoStore.setSellerStatus(seller.id, "suspended");
    demoStore.signOut();
    demoStore.signIn("seller@example.com", "secret123");

    const result = demoStore.createOrder(order);
    expect("error" in result).toBe(true);
  });

  it("stops orders at the free plan limit", () => {
    demoStore.signUp(signup);
    const limit = demoStore.settings().freePlanMonthlyOrders;
    demoStore.updateSettings({ ...demoStore.settings(), freePlanMonthlyOrders: 1 });
    expect("order" in demoStore.createOrder(order)).toBe(true);
    const blocked = demoStore.createOrder(order);
    expect("error" in blocked).toBe(true);
    demoStore.updateSettings({ ...demoStore.settings(), freePlanMonthlyOrders: limit });
  });

  it("hides a suspended store's public tracking page", () => {
    demoStore.signUp(signup);
    const created = demoStore.createOrder(order);
    if (!("order" in created)) throw new Error("order not created");
    const seller = demoStore.seller();
    if (!seller) throw new Error("no seller");

    expect(demoStore.publicOrder(created.order.publicId)).not.toBeNull();

    demoStore.signIn("admin@orderly.app", "admin1234");
    demoStore.setSellerStatus(seller.id, "suspended");
    demoStore.signOut();

    expect(demoStore.publicOrder(created.order.publicId)).toBeNull();
  });

  it("never treats a normal user as an admin", () => {
    demoStore.signUp(signup);
    expect(demoStore.isAdmin()).toBe(false);
    expect(demoStore.stats).toBeTypeOf("function");
  });

  it("records an audit entry for every admin action", () => {
    demoStore.signIn("admin@orderly.app", "admin1234");
    const before = demoStore.auditLog().length;
    const seller = demoStore.sellers()[0];
    demoStore.setSellerStatus(seller.id, "suspended");
    const after = demoStore.auditLog();
    expect(after.length).toBe(before + 1);
    expect(after[0].action).toBe("seller.status_changed");
    expect(after[0].details).toEqual({ status: "suspended" });
    expect(after[0].actorEmail).toBe("admin@orderly.app");
  });
});
