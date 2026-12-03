import { describe, expect, it } from "vitest";
import { seal } from "@/lib/gateways/seal";
import { unsealGatewaySecrets } from "@/lib/gateways/validate";

const env = { GATEWAY_SEAL_KEY: "k".repeat(40) } as unknown as NodeJS.ProcessEnv;
const good = { secretKey: "egy_sk_test_abcdef123456", hmacSecret: "ABCDEF0123456789abcdef" };
const blobOf = (v: unknown) => seal("paymob", v as Record<string, string>, env)!;

describe("unsealGatewaySecrets (paymob credential schema)", () => {
  it("accepts exactly the secret fields, correctly typed", () => {
    expect(unsealGatewaySecrets("paymob", blobOf(good), env)).toEqual(good);
  });
  it("rejects an empty object, an array and non-object JSON", () => {
    expect(unsealGatewaySecrets("paymob", blobOf({}), env)).toBeNull();
    expect(unsealGatewaySecrets("paymob", blobOf([good]), env)).toBeNull();
    expect(unsealGatewaySecrets("paymob", blobOf("text"), env)).toBeNull();
    expect(unsealGatewaySecrets("paymob", blobOf(null), env)).toBeNull();
  });
  it("rejects missing, extra, wrong-type and malformed fields", () => {
    expect(unsealGatewaySecrets("paymob", blobOf({ secretKey: good.secretKey }), env)).toBeNull();
    expect(unsealGatewaySecrets("paymob", blobOf({ ...good, extra: "x" }), env)).toBeNull();
    expect(unsealGatewaySecrets("paymob", blobOf({ secretKey: 12345678, hmacSecret: good.hmacSecret }), env)).toBeNull();
    expect(unsealGatewaySecrets("paymob", blobOf({ secretKey: "short", hmacSecret: good.hmacSecret }), env)).toBeNull();
    expect(unsealGatewaySecrets("paymob", blobOf({ secretKey: good.secretKey, hmacSecret: "has spaces and symbols!!" }), env)).toBeNull();
  });
  it("rejects a blob sealed for another gateway, an unknown gateway and garbage", () => {
    expect(unsealGatewaySecrets("kashier", blobOf(good), env)).toBeNull();
    expect(unsealGatewaySecrets("nope", blobOf(good), env)).toBeNull();
    expect(unsealGatewaySecrets("paymob", "not-a-blob", env)).toBeNull();
  });
});

const kashierGood = { apiKey: "kashier_pay_key_123456", secretKey: "kashier_secret_abcdef" };
const kashierBlob = (v: unknown) => seal("kashier", v as Record<string, string>, env)!;
const fawryGood = { securityKey: "fawry_security_key_123" };
const fawryBlob = (v: unknown) => seal("fawry", v as Record<string, string>, env)!;

describe("unsealGatewaySecrets (kashier credential schema)", () => {
  it("accepts exactly the kashier secret fields, correctly typed", () => {
    expect(unsealGatewaySecrets("kashier", kashierBlob(kashierGood), env)).toEqual(kashierGood);
  });
  it("rejects missing, extra, wrong-type and malformed fields", () => {
    expect(unsealGatewaySecrets("kashier", kashierBlob({ apiKey: kashierGood.apiKey }), env)).toBeNull();
    expect(unsealGatewaySecrets("kashier", kashierBlob({ ...kashierGood, extra: "x" }), env)).toBeNull();
    expect(unsealGatewaySecrets("kashier", kashierBlob({ apiKey: 123456789, secretKey: kashierGood.secretKey }), env)).toBeNull();
    expect(unsealGatewaySecrets("kashier", kashierBlob({ apiKey: "tiny", secretKey: kashierGood.secretKey }), env)).toBeNull();
    expect(unsealGatewaySecrets("kashier", kashierBlob({ apiKey: "has spaces in it", secretKey: kashierGood.secretKey }), env)).toBeNull();
  });
  it("rejects a blob sealed for another gateway", () => {
    expect(unsealGatewaySecrets("kashier", fawryBlob(fawryGood), env)).toBeNull();
    expect(unsealGatewaySecrets("kashier", blobOf(good), env)).toBeNull();
  });
});

describe("unsealGatewaySecrets (fawry credential schema)", () => {
  it("accepts exactly the fawry secret field, correctly typed", () => {
    expect(unsealGatewaySecrets("fawry", fawryBlob(fawryGood), env)).toEqual(fawryGood);
  });
  it("rejects an empty object, missing, extra, wrong-type and malformed fields", () => {
    expect(unsealGatewaySecrets("fawry", fawryBlob({}), env)).toBeNull();
    expect(unsealGatewaySecrets("fawry", fawryBlob({ ...fawryGood, extra: "x" }), env)).toBeNull();
    expect(unsealGatewaySecrets("fawry", fawryBlob({ securityKey: 12345678 }), env)).toBeNull();
    expect(unsealGatewaySecrets("fawry", fawryBlob({ securityKey: "tiny" }), env)).toBeNull();
    expect(unsealGatewaySecrets("fawry", fawryBlob({ securityKey: "has spaces in it" }), env)).toBeNull();
  });
  it("rejects a blob sealed for another gateway", () => {
    expect(unsealGatewaySecrets("fawry", kashierBlob(kashierGood), env)).toBeNull();
    expect(unsealGatewaySecrets("fawry", blobOf(good), env)).toBeNull();
  });
});

describe("the save and enable actions reject every non-paymob gateway", () => {
  it("saveGatewayAction and setGatewayEnabledAction refuse kashier and fawry before any work", async () => {
    const { saveGatewayAction, setGatewayEnabledAction } = await import("@/app/actions/gateways");
    for (const id of ["kashier", "fawry"] as const) {
      const save = await saveGatewayAction(id, { mode: "test", fields: {} });
      const toggle = await setGatewayEnabledAction(id, true);
      expect(save.ok).toBe(false);
      expect(toggle.ok).toBe(false);
      if (!save.ok) expect(save.error).toContain("Paymob");
      if (!toggle.ok) expect(toggle.error).toContain("Paymob");
    }
  });
});
