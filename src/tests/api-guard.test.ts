import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { apiMutationAllowed, originMatchesHost } from "@/lib/api-guard";

const base = { method: "POST", path: "/api/pay/start", origin: "https://orderly-eg.vercel.app", host: "orderly-eg.vercel.app", site: "same-origin", proto: "https:" };

describe("api mutation guard", () => {
  it("lets a same-origin browser POST through", () => {
    expect(apiMutationAllowed(base)).toBe(true);
  });
  it("refuses a cross-site POST even with a matching Origin", () => {
    expect(apiMutationAllowed({ ...base, site: "cross-site" })).toBe(false);
  });
  it("refuses a missing sec-fetch-site when the Origin does not match", () => {
    expect(apiMutationAllowed({ ...base, site: null, origin: "https://evil.example" })).toBe(false);
  });
  it("accepts a missing sec-fetch-site only when the Origin matches", () => {
    expect(apiMutationAllowed({ ...base, site: null })).toBe(true);
  });
  it("refuses when both headers are missing (no cookie-bearing browser context)", () => {
    expect(apiMutationAllowed({ ...base, site: null, origin: null })).toBe(false);
  });
  it("compares the scheme as well as the host", () => {
    expect(originMatchesHost("http://orderly-eg.vercel.app", "orderly-eg.vercel.app", "https:")).toBe(false);
    expect(apiMutationAllowed({ ...base, origin: "http://orderly-eg.vercel.app" })).toBe(false);
  });
  it("webhooks and cron are exempt (they authenticate with signatures and secrets)", () => {
    expect(apiMutationAllowed({ ...base, path: "/api/webhooks/paymob/00000000-0000-4000-8000-000000000001", origin: null, site: null })).toBe(true);
    expect(apiMutationAllowed({ ...base, path: "/api/webhooks/orders/shopify/tok", origin: null, site: null })).toBe(true);
    expect(apiMutationAllowed({ ...base, path: "/api/cron/daily", origin: null, site: null })).toBe(true);
  });
  it("non-mutating methods are untouched", () => {
    expect(apiMutationAllowed({ ...base, method: "GET", origin: null, site: null })).toBe(true);
  });
  it("covers PUT, PATCH and DELETE too", () => {
    for (const method of ["PUT", "PATCH", "DELETE"]) {
      expect(apiMutationAllowed({ ...base, method, site: "cross-site" })).toBe(false);
      expect(apiMutationAllowed({ ...base, method })).toBe(true);
    }
  });
  it("the middleware wires the guard to /api and keeps the server-action gate", () => {
    const mw = readFileSync("src/middleware.ts", "utf8");
    expect(mw).toContain('pathname.startsWith("/api/")');
    expect(mw).toContain("apiMutationAllowed(");
    expect(mw).toContain("originMatchesHost(");
    expect(mw).toContain('headers.has("next-action")');
  });
});
