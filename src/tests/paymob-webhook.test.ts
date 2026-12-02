import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import { paymobHmac, paymobHmacValid, readPaymobTransaction } from "@/lib/gateways/paymob-webhook";

const tx = {
  amount_cents: 31000,
  created_at: "2026-11-29T22:00:00.000000",
  currency: "EGP",
  error_occured: false,
  has_parent_transaction: false,
  id: 987654,
  integration_id: 1234,
  is_3d_secure: true,
  is_auth: false,
  is_capture: false,
  is_refunded: false,
  is_standalone_payment: true,
  is_voided: false,
  order: { id: 555, merchant_order_id: "0123456789abcdef0123456789abcdef" },
  owner: 42,
  pending: false,
  source_data: { pan: "2346", sub_type: "MasterCard", type: "card" },
  success: true,
  is_live: false,
};
const secret = "ABCDEF0123456789ABCDEF0123456789";

describe("paymob webhook", () => {
  it("accepts a correct signature and rejects any change", () => {
    const sig = paymobHmac(tx, secret);
    expect(paymobHmacValid(tx, sig, secret)).toBe(true);
    expect(paymobHmacValid({ ...tx, amount_cents: 100 }, sig, secret)).toBe(false);
    expect(paymobHmacValid(tx, sig, "other-secret-value-0000")).toBe(false);
    expect(paymobHmacValid(tx, "", secret)).toBe(false);
    expect(paymobHmacValid(tx, "zz".repeat(64), secret)).toBe(false);
  });
  it("reads the paid result", () => {
    expect(readPaymobTransaction(tx, "test")).toMatchObject({ success: true, amountCents: 31000, txn: "987654", refPrefix: "0123456789abcdef0123456789abcdef" });
  });
  it("does not treat pending, failed, voided or non-EGP as paid", () => {
    for (const patch of [{ pending: true }, { success: false }, { is_voided: true }, { is_refunded: true }, { currency: "USD" }, { error_occured: true }]) {
      expect(readPaymobTransaction({ ...tx, ...patch }, "test")?.success).toBe(false);
    }
  });
  it("rejects a missing or malformed order reference", () => {
    expect(readPaymobTransaction({ ...tx, order: { id: 1, merchant_order_id: "abc" } }, "test")).toBeNull();
  });
});

describe("paymob callback mapping", () => {
  it("reads the Paymob order id and compares the integration id as text", () => {
    const r = readPaymobTransaction(tx, "test")!;
    expect(r.paymobOrderId).toBe("555");
    // the intention sends payment_methods as JSON numbers; the callback carries a number too, the seller field is text
    expect(typeof tx.integration_id).toBe("number");
    expect(r.integrationId).toBe("1234");
    expect("1234,5678".split(",").includes(r.integrationId)).toBe(true);
  });
  it("refuses a callback with no Paymob order id", () => {
    expect(readPaymobTransaction({ ...tx, order: { merchant_order_id: "0123456789abcdef0123456789abcdef" } }, "test")).toBeNull();
  });
  it("success=true alone is not enough", () => {
    for (const bad of [{ pending: true }, { error_occured: true }, { is_voided: true }, { is_refunded: true }, { currency: "USD" }]) {
      expect(readPaymobTransaction({ ...tx, ...bad }, "test")!.success).toBe(false);
    }
  });
  it("auth-only, capture-step and wrong-mode callbacks are not payments", () => {
    for (const bad of [{ is_auth: true }, { is_capture: true }]) expect(readPaymobTransaction({ ...tx, ...bad }, "test")!.success).toBe(false);
    const noLive: Record<string, unknown> = { ...tx };
    delete noLive.is_live;
    expect(readPaymobTransaction(noLive, "test")).toBeNull();
    expect(readPaymobTransaction({ ...tx, is_live: "false" }, "test")).toBeNull();
    // wrong mode is now rejected outright (null), stronger than "not paid"
    expect(readPaymobTransaction({ ...tx, is_live: true }, "test")).toBeNull();
    expect(readPaymobTransaction({ ...tx, is_live: false }, "test")!.success).toBe(true);
    expect(readPaymobTransaction({ ...tx, is_live: false }, "live")).toBeNull();
  });
  it("the redirect handler never changes order state", () => {
    const track = fs.readdirSync("src/app/track", { recursive: true }).map(String).filter((f) => /\.(ts|tsx)$/.test(f));
    for (const f of track) expect(fs.readFileSync(`src/app/track/${f}`, "utf8")).not.toMatch(/record_gateway_payment|payment_status\s*[:=]/);
  });
});
describe("readPaymobTransaction malformed payloads", () => {
  const valid = () => ({
    order: { merchant_order_id: "a".repeat(32), id: 123456 },
    id: "98765",
    amount_cents: 5000,
    is_live: false,
    success: true,
    pending: false,
    error_occured: false,
    currency: "EGP",
    integration_id: "42",
  });
  it("accepts the well-formed baseline", () => {
    const r = readPaymobTransaction(valid() as never, "test");
    expect(r?.success).toBe(true);
    expect(r?.amountCents).toBe(5000);
  });
  it("rejects wrong field types", () => {
    expect(readPaymobTransaction({ ...valid(), is_live: "true" } as never, "test")).toBeNull();
    expect(readPaymobTransaction({ ...valid(), amount_cents: "abc" } as never, "test")).toBeNull();
    expect(readPaymobTransaction({ ...valid(), order: "x" } as never, "test")).toBeNull();
    expect(readPaymobTransaction({ ...valid(), success: 1 } as never, "test")?.success).not.toBe(true);
  });
  it("rejects missing fields and empty payloads", () => {
    expect(readPaymobTransaction({} as never, "test")).toBeNull();
    expect(readPaymobTransaction({ is_live: false } as never, "test")).toBeNull();
    const noRef = valid();
    (noRef.order as Record<string, unknown>).merchant_order_id = "not-hex";
    expect(readPaymobTransaction(noRef as never, "test")).toBeNull();
    expect(readPaymobTransaction({ ...valid(), amount_cents: -5 } as never, "test")).toBeNull();
    expect(readPaymobTransaction({ ...valid(), amount_cents: 1.5 } as never, "test")).toBeNull();
  });

  it("a live callback is only paid in live mode and a test callback only in test mode", () => {
    expect(readPaymobTransaction({ ...valid(), is_live: true } as never, "live")?.success).toBe(true);
    // live mode rejects a test transaction outright
    expect(readPaymobTransaction(valid() as never, "live")).toBeNull();
    // test mode rejects a live transaction outright
    expect(readPaymobTransaction({ ...valid(), is_live: true } as never, "test")).toBeNull();
  });
  it("ignores unexpected extra fields", () => {
    const r = readPaymobTransaction({ ...valid(), hacker: "drop table", nested: { a: [1, 2] } } as never, "test");
    expect(r?.success).toBe(true);
  });
});
