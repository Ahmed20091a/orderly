import { describe, expect, it } from "vitest";
import { seal, unseal } from "@/lib/gateways/seal";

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
  it("rejects a bit-flipped genuine blob", () => {
    const b = seal("paymob", { api_key: "x" }, env)!;
    const raw = Buffer.from(b, "base64url");
    raw[raw.length - 1] ^= 1;
    expect(unseal("paymob", raw.toString("base64url"), env)).toBeNull();
  });
});
