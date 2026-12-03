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
