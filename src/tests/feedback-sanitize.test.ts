import { describe, expect, it } from "vitest";

/** The body sanitizer must strip control bytes only — never spaces, hyphens, Arabic text, or newlines. */
describe("feedback body sanitization", () => {
  const sanitize = (s: string) => s.replace(/[\x00-\x08\x0b-\x1f]/g, "");
  it("keeps normal text intact", () => {
    expect(sanitize("منتج well-made بتاريخ 2026-12-02")).toBe("منتج well-made بتاريخ 2026-12-02");
    expect(sanitize("سطر أول\nسطر تاني")).toBe("سطر أول\nسطر تاني");
    expect(sanitize("a-b c_d")).toBe("a-b c_d");
  });
  it("strips control bytes", () => {
    expect(sanitize("a\u001cb\u0000c")).toBe("abc");
    expect(sanitize("ab")).toBe("ab");
  });
});
