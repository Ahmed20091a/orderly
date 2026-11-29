import { describe, expect, it } from "vitest";
import { createPublicId, formatMoney, whatsappShareLink } from "@/lib/utils";

describe("public order id", () => {
  it("is 48 hex characters (192 bits) and unique", () => {
    const ids = new Set(Array.from({ length: 200 }, () => createPublicId()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(/^[a-f0-9]{48}$/);
  });
});

describe("public order id: generation, randomness, shape", () => {
  it("1000 ids are unique, 48 lowercase hex, and every hex digit appears with sane frequency", () => {
    const ids = Array.from({ length: 1000 }, () => createPublicId());
    expect(new Set(ids).size).toBe(1000);
    const counts = new Map<string, number>();
    for (const id of ids) {
      expect(id).toMatch(/^[a-f0-9]{48}$/);
      for (const ch of id) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
    const expected = (1000 * 48) / 16;
    expect(counts.size).toBe(16);
    for (const n of counts.values()) expect(Math.abs(n - expected)).toBeLessThan(expected * 0.1);
  });
});

describe("formatMoney", () => {
  it("adds the Egyptian pound suffix", () => {
    expect(formatMoney(1200)).toContain("ج.م");
  });
});

describe("whatsappShareLink", () => {
  it("strips the plus sign and encodes the message", () => {
    const link = whatsappShareLink("+201012345678", "طلبك جاهز");
    expect(link.startsWith("https://wa.me/201012345678?text=")).toBe(true);
    expect(link).toContain(encodeURIComponent("طلبك جاهز"));
  });
});
