import { describe, expect, it } from "vitest";
import { sanitizeClientError } from "@/lib/client-error";

describe("client error report", () => {
  it("rejects empty input", () => {
    expect(sanitizeClientError(null)).toBeNull();
    expect(sanitizeClientError({ message: "  " })).toBeNull();
    expect(sanitizeClientError({ message: 5 })).toBeNull();
  });
  it("trims length and control characters", () => {
    const r = sanitizeClientError({ name: "E", message: "a\nb" + "x".repeat(900), digest: "d", path: "/x" });
    expect(r?.message.length).toBeLessThanOrEqual(300);
    expect(r?.message).not.toMatch(/[\n\r]/);
  });
  it("drops query strings and id-like path parts", () => {
    const r = sanitizeClientError({ message: "m", path: "/track/6fdb940348ea44c7b20b6d77ba69bdb0a76ef1bcbe520ba1?x=1" });
    expect(r?.path).toBe("/track/:id");
  });
});
