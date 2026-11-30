import { describe, expect, it } from "vitest";
import { makeResetTicket, readResetTicket } from "@/lib/reset-code";

const PEPPER = "test-pepper-value-for-unit-tests-only";
const USER = "123e4567-e89b-42d3-a456-426614174000";

describe("reset ticket", () => {
  it("reads back the account and a nonce", () => {
    const t = makeResetTicket(USER, PEPPER);
    const r = readResetTicket(t, PEPPER);
    expect(r?.userId).toBe(USER);
    expect(r?.nonce).toMatch(/^[0-9a-f]{24}$/);
  });
  it("expires after ten minutes", () => {
    const t = makeResetTicket(USER, PEPPER, 1_000_000);
    expect(readResetTicket(t, PEPPER, 1_000_000 + 9 * 60 * 1000)).not.toBeNull();
    expect(readResetTicket(t, PEPPER, 1_000_000 + 10 * 60 * 1000 + 1)).toBeNull();
  });
  it("refuses a ticket made with another key, an edited body, or junk", () => {
    const t = makeResetTicket(USER, PEPPER);
    expect(readResetTicket(t, "another-pepper")).toBeNull();
    const [body, mac] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "00000000-0000-4000-8000-000000000000", e: Date.now() + 1e6, n: "aa" })).toString("base64url");
    expect(readResetTicket(`${forged}.${mac}`, PEPPER)).toBeNull();
    expect(readResetTicket(`${body}.`, PEPPER)).toBeNull();
    expect(readResetTicket(undefined, PEPPER)).toBeNull();
    expect(readResetTicket("x".repeat(500), PEPPER)).toBeNull();
    expect(readResetTicket("nodot", PEPPER)).toBeNull();
  });
});
