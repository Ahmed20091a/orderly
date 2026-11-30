import { describe, expect, it } from "vitest";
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
    expect(readPaymobTransaction(tx)).toMatchObject({ success: true, amountCents: 31000, txn: "987654", refPrefix: "0123456789abcdef0123456789abcdef" });
  });
  it("does not treat pending, failed, voided or non-EGP as paid", () => {
    for (const patch of [{ pending: true }, { success: false }, { is_voided: true }, { is_refunded: true }, { currency: "USD" }, { error_occured: true }]) {
      expect(readPaymobTransaction({ ...tx, ...patch })?.success).toBe(false);
    }
  });
  it("rejects a missing or malformed order reference", () => {
    expect(readPaymobTransaction({ ...tx, order: { id: 1, merchant_order_id: "abc" } })).toBeNull();
  });
});
