import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AUTH_TAG_LENGTH, seal, unseal } from "@/lib/gateways/seal";

const env = { GATEWAY_SEAL_KEY: "k".repeat(40) } as unknown as NodeJS.ProcessEnv;
const other = { GATEWAY_SEAL_KEY: "j".repeat(40) } as unknown as NodeJS.ProcessEnv;

describe("sealed ciphertext cannot be forged by a seller who can write the column", () => {
  it("round trips a genuine blob", () => {
    const b = seal("paymob", { api_key: "x" }, env)!;
    expect(unseal("paymob", b, env)).toEqual({ api_key: "x" });
  });
  it("rejects arbitrary junk of valid length", () => {
    expect(unseal("paymob", "A".repeat(40), env)).toBeNull();
    expect(unseal("paymob", "A".repeat(200), env)).toBeNull();
  });
  it("rejects a blob sealed under a different key", () => {
    expect(unseal("paymob", seal("paymob", { api_key: "x" }, other)!, env)).toBeNull();
  });
  it("rejects a blob bound to another gateway id (AAD)", () => {
    expect(unseal("paymob", seal("other", { api_key: "x" }, env)!, env)).toBeNull();
  });
  it("pins the GCM tag at 16 bytes so a truncated tag cannot authenticate", () => {
    const key = createHash("sha256").update(String(env.GATEWAY_SEAL_KEY)).digest();
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(Buffer.from("paymob"));
    Buffer.concat([c.update("{}", "utf8"), c.final()]);
    const tag = c.getAuthTag();
    expect(AUTH_TAG_LENGTH).toBe(16);
    expect(tag.length).toBe(AUTH_TAG_LENGTH);
    const d = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: AUTH_TAG_LENGTH });
    d.setAAD(Buffer.from("paymob"));
    expect(() => d.setAuthTag(tag.subarray(0, 4))).toThrow();
  });
  it("rejects a blob truncated inside the tag region (authentication fails)", () => {
    const b = seal("paymob", { api_key: "x" }, env)!;
    const raw = Buffer.from(b, "base64url");
    const shortTag = Buffer.concat([raw.subarray(0, 12), raw.subarray(12, 16), raw.subarray(28)]);
    expect(unseal("paymob", shortTag.toString("base64url"), env)).toBeNull();
  });
  it("rejects a blob built with only the first 4 bytes of the real tag", () => {
    const b = seal("paymob", { api_key: "x" }, env)!;
    const raw = Buffer.from(b, "base64url");
    const four = Buffer.concat([raw.subarray(0, 12), raw.subarray(12, 16)]);
    expect(unseal("paymob", four.toString("base64url"), env)).toBeNull();
  });
  it("rejects a blob whose tag bytes were tampered with at full length", () => {
    const b = seal("paymob", { api_key: "x" }, env)!;
    const raw = Buffer.from(b, "base64url");
    raw[20] ^= 1; // inside the 16-byte tag at bytes 12..27
    expect(unseal("paymob", raw.toString("base64url"), env)).toBeNull();
  });
  it("rejects a blob whose ciphertext was tampered with", () => {
    const b = seal("paymob", { api_key: "x" }, env)!;
    const raw = Buffer.from(b, "base64url");
    raw[30] ^= 1; // inside the body, past iv 12 + tag 16
    expect(unseal("paymob", raw.toString("base64url"), env)).toBeNull();
  });
  it("returns null, without throwing, for blobs shorter than the iv plus tag", () => {
    const b = seal("paymob", { api_key: "x" }, env)!;
    const raw = Buffer.from(b, "base64url");
    for (const len of [0, 1, 11, 12, 20, 27, 28]) {
      const cut = raw.subarray(0, len).toString("base64url");
      expect(() => unseal("paymob", cut, env)).not.toThrow();
      expect(unseal("paymob", cut, env)).toBeNull();
    }
  });
  it("rejects a blob longer than the minimum that carries only four tag bytes", () => {
    const key = createHash("sha256").update(String(env.GATEWAY_SEAL_KEY)).digest();
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(Buffer.from("paymob"));
    const body = Buffer.concat([c.update(JSON.stringify({ api_key: "x" }), "utf8"), c.final()]);
    const forged = Buffer.concat([iv, c.getAuthTag().subarray(0, 4), body]);
    expect(forged.length).toBeGreaterThan(29);
    const blob = forged.toString("base64url");
    expect(() => unseal("paymob", blob, env)).not.toThrow();
    expect(unseal("paymob", blob, env)).toBeNull();
  });
  it("still decrypts a blob sealed before the tag-length fix (format unchanged)", () => {
    // Produced by the pre-fix implementation: iv 12 + tag 16 + body, key "k" x 40, aad "paymob".
    const legacy = "ABEiM0RVZneImaq7TAy3z660XoCzJZ4nSRY1zDfKLOKgByVqWLO3mbwt03Onsn_a";
    expect(unseal("paymob", legacy, env)).toEqual({ api_key: "legacy" });
  });
  it("rejects a bit-flipped genuine blob", () => {
    const b = seal("paymob", { api_key: "x" }, env)!;
    const raw = Buffer.from(b, "base64url");
    raw[raw.length - 1] ^= 1;
    expect(unseal("paymob", raw.toString("base64url"), env)).toBeNull();
  });
});
