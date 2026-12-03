import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { GATEWAYS, splitFields } from "@/lib/gateways/catalog";
import { seal, unseal } from "@/lib/gateways/seal";
import { createPayment, fawrySignature, kashierRequest, paymobRequest, type PayRequest } from "@/lib/gateways/providers";
import { sanitizeConfig, toPublicConfig } from "@/lib/pricing";

const env = { GATEWAY_SEAL_KEY: "k".repeat(40) } as unknown as NodeJS.ProcessEnv;
const base = (over: Partial<PayRequest>): PayRequest => ({
  gateway: "paymob",
  mode: "test",
  fields: { publicKey: "egy_pk_test_abcdefgh", integrationId: "123,456", merchantId: "MID-1-2", merchantCode: "CODE123456" },
  secrets: { secretKey: "sk_test_secretvalue", apiKey: "apikeyvalue1", securityKey: "securekey1" },
  amount: 250.5,
  orderRef: "a".repeat(48),
  returnUrl: "https://shop.example/track/abc",
  customer: { name: "Ali Hassan", phone: "01012345678" },
  ...over,
});
const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

function tamper(b: string) {
  const i = Math.floor(b.length / 2);
  return b.slice(0, i) + (b[i] === "A" ? "B" : "A") + b.slice(i + 1);
}

describe("gateway secrets", () => {
  it("seals and opens, and fails for another gateway or a changed blob", () => {
    const blob = seal("kashier", { secretKey: "abc12345" }, env)!;
    expect(blob).not.toContain("abc12345");
    expect(unseal("kashier", blob, env)).toEqual({ secretKey: "abc12345" });
    expect(unseal("paymob", blob, env)).toBeNull();
    expect(unseal("kashier", tamper(blob), env)).toBeNull();
  });
  it("refuses to seal without a long server key", () => {
    expect(seal("fawry", { securityKey: "x" }, {} as NodeJS.ProcessEnv)).toBeNull();
    expect(seal("fawry", { securityKey: "x" }, { GATEWAY_SEAL_KEY: "short" } as unknown as NodeJS.ProcessEnv)).toBeNull();
  });
  it("splits public and secret fields and validates them", () => {
    const ok = splitFields("kashier", { merchantId: "MID-12-34", apiKey: "abcdefgh1", secretKey: "abcdefgh2" });
    expect(ok.ok && ok.pub).toEqual({ merchantId: "MID-12-34" });
    expect(ok.ok && Object.keys(ok.secret).sort()).toEqual(["apiKey", "secretKey"]);
    expect(splitFields("kashier", { merchantId: "bad", apiKey: "abcdefgh1", secretKey: "abcdefgh2" }).ok).toBe(false);
    expect(splitFields("fawry", { merchantCode: "CODE1234", securityKey: "has space 123" }).ok).toBe(false);
    expect(Object.keys(GATEWAYS)).toEqual(["paymob", "kashier", "fawry"]);
  });
});

describe("gateway requests", () => {
  it("builds the Paymob intention in cents with the token header", () => {
    const r = paymobRequest(base({}));
    expect(r.url).toBe("https://accept.paymob.com/v1/intention/");
    const body = JSON.parse(r.init.body);
    expect(body.amount).toBe(25050);
    expect(body.payment_methods).toEqual([123, 456]);
    expect(body.special_reference).toHaveLength(32);
    expect((r.init.headers as Record<string, string>).Authorization).toBe("Token sk_test_secretvalue");
  });
  it("sends complete Paymob billing data with an Egyptian phone and country", () => {
    const body = JSON.parse(paymobRequest(base({ customer: { name: "Ahmed Eid", phone: "010 6354 9968" } })).init.body);
    expect(body.billing_data.phone_number).toBe("+201063549968");
    expect(body.billing_data.country).toBe("EGY");
    for (const k of ["first_name", "last_name", "email", "street", "building", "floor", "apartment", "city", "state"]) {
      expect(typeof body.billing_data[k]).toBe("string");
      expect(body.billing_data[k]).not.toBe("");
    }
    expect(JSON.parse(paymobRequest(base({ customer: { name: "X", phone: "+201063549968" } })).init.body).billing_data.phone_number).toBe("+201063549968");
    expect(JSON.parse(paymobRequest(base({ customer: { name: "X", phone: "00201063549968" } })).init.body).billing_data.phone_number).toBe("+201063549968");
    expect(body.amount).toBe(body.items.reduce((s: number, i: { amount: number }) => s + i.amount, 0));
  });
  it("uses the test or live Kashier host", () => {
    expect(kashierRequest(base({ gateway: "kashier" })).url).toBe("https://test-api.kashier.io/v3/payment/sessions");
    expect(kashierRequest(base({ gateway: "kashier", mode: "live" })).url).toBe("https://api.kashier.io/v3/payment/sessions");
  });
  it("signs the Fawry charge as documented (plain sha256, fields in order, key last)", () => {
    const sig = fawrySignature({ merchantCode: "M", merchantRefNum: "R", profileId: "P", method: "PAYATFAWRY", amount: 10, securityKey: "K" });
    expect(sig).toBe(createHash("sha256").update("MRPPAYATFAWRY10.00K").digest("hex"));
  });
  it("returns the redirect or reference from each gateway and never trusts a foreign host", async () => {
    const p = await createPayment(base({}), reply(201, { client_secret: "cs_123" }));
    expect(p.ok && p.url).toContain("https://eg.checkout.paymob.com/?publicKey=egy_pk_test_abcdefgh&clientSecret=cs_123");
    const k = await createPayment(base({ gateway: "kashier" }), reply(200, { sessionUrl: "https://payments.kashier.io/session/x" }));
    expect(k.ok && k.url).toBe("https://payments.kashier.io/session/x");
    const evil = await createPayment(base({ gateway: "kashier" }), reply(200, { sessionUrl: "https://evil.example/pay" }));
    expect(evil.ok).toBe(false);
    const f = await createPayment(base({ gateway: "fawry" }), reply(200, { statusCode: 200, referenceNumber: "9876543" }));
    expect(f.ok && f.reference).toBe("9876543");
  });
  it("returns the Paymob order id from the intention so it can be bound to the order", async () => {
    const p = await createPayment(base({}), reply(201, { client_secret: "cs_123", intention_order_id: 987654321 }));
    expect(p.ok && p.reference).toBe("987654321");
    const missing = await createPayment(base({}), reply(201, { client_secret: "cs_123" }));
    expect(missing.ok && missing.reference).toBeUndefined();
  });
  it("reports gateway errors without leaking their body", async () => {
    const r = await createPayment(base({}), reply(401, { detail: "sk_test_secretvalue is wrong" }));
    expect(r).toEqual({ ok: false, error: expect.any(String) });
    expect(JSON.stringify(r)).not.toContain("sk_test");
  });
});

describe("public config and gateways", () => {
  it("keeps gateway ids as options but exposes no keys", () => {
    const cfg = sanitizeConfig({ payOptions: ["cash", "paymob", "bogus" as never] });
    expect(cfg.payOptions).toEqual(["cash", "paymob"]);
    expect(toPublicConfig(cfg).transferHandle).toBe("");
    expect(JSON.stringify(toPublicConfig(cfg))).not.toMatch(/secret|sealed|apiKey/i);
  });
});

import { demoStore } from "@/lib/demo/store";
import { rawSignUp } from "./confirm-helper";

describe("email confirmation", () => {
  it("blocks login until the link is used, and the link works once", () => {
    const email = `new-${Math.random().toString(36).slice(2)}@orderly.app`;
    const up = rawSignUp({ email, password: "secret1234", storeName: "متجر", ownerName: "اسم", phone: "01000000099" });
    expect("session" in up && up.session.pendingConfirmation).toBe(true);
    expect(demoStore.signIn(email, "secret1234")).toEqual({ error: "فعّل بريدك الأول من رابط التأكيد" });
    const token = "session" in up ? up.session.confirmToken! : "";
    expect(demoStore.confirmEmail("0".repeat(48))).toHaveProperty("error");
    expect(demoStore.confirmEmail(token)).toEqual({ ok: true });
    expect("session" in demoStore.signIn(email, "secret1234")).toBe(true);
    expect(demoStore.confirmEmail(token)).toHaveProperty("error");
  });
});
