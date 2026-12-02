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

import { loginWithReturn, safeDashboardNext } from "@/lib/safe-next";

describe("dashboard return path", () => {
  it("keeps plain dashboard paths only", () => {
    expect(safeDashboardNext("?next=/dashboard/orders")).toBe("/dashboard/orders");
    expect(safeDashboardNext("?next=/dashboard/orders/abc-123")).toBe("/dashboard/orders/abc-123");
  });
  it("refuses anything that could leave the site", () => {
    for (const v of ["https://evil.com", "//evil.com", "/\\evil.com", "/dashboard/../admin", "/dashboardx", "/dashboard?x=1", "/admin", "javascript:alert(1)", "/dashboard//evil.com", "/dashboard/a/b/c/d"]) {
      expect(safeDashboardNext(`?next=${encodeURIComponent(v)}`)).toBeNull();
    }
  });
  it("builds the sign-in address", () => {
    expect(loginWithReturn("/dashboard/orders")).toBe("/login?next=%2Fdashboard%2Forders");
    expect(loginWithReturn("/dashboard")).toBe("/login");
    expect(loginWithReturn("/x")).toBe("/login");
  });
});
