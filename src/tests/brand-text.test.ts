import { describe, expect, it } from "vitest";
import { cleanBrand } from "@/lib/brand-text";

describe("support name and welcome cleaning", () => {
  it("strips angle brackets like the visitor name", () => {
    expect(cleanBrand('<img src=x onerror="a()">سارة', 30, true)).toBe('img src=x onerror="a()"سارة');
    expect(cleanBrand("<script>", 30, true)).toBe("script");
  });
  it("keeps the name on one line and caps length", () => {
    expect(cleanBrand("a\nb", 30, true)).toBe("a b");
    expect(cleanBrand("x".repeat(50), 30, true)).toHaveLength(30);
  });
  it("keeps line breaks in the welcome", () => {
    expect(cleanBrand("سطر\nسطر", 300, false)).toBe("سطر\nسطر");
  });
});
