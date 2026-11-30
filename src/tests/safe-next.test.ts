import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/safe-next";

describe("return path after customer login", () => {
  it("accepts a store page and the store list", () => {
    expect(safeNext("?next=/s/my-shop")).toBe("/s/my-shop");
    expect(safeNext("?next=/stores")).toBe("/stores");
  });
  it("rejects anything else", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/admin", "/s/../admin", "/s/a", "/dashboard", "javascript:alert(1)", ""]) {
      expect(safeNext(`?next=${encodeURIComponent(bad)}`), bad).toBeNull();
    }
    expect(safeNext("")).toBeNull();
  });
});
