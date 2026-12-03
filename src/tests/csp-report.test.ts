import { describe, expect, it } from "vitest";
import { parseCspReports } from "@/lib/csp-report";
import { buildCsp } from "@/lib/csp";

describe("parseCspReports", () => {
  it("parses the legacy report-uri shape", () => {
    const rows = parseCspReports({
      "csp-report": {
        "violated-directive": "script-src",
        "blocked-uri": "https://evil.example/x.js",
        "document-uri": "https://orderly-eg.vercel.app/",
        disposition: "enforce",
      },
    });
    expect(rows).toEqual([
      { directive: "script-src", blockedUri: "https://evil.example/x.js", documentUrl: "https://orderly-eg.vercel.app/", disposition: "enforce" },
    ]);
  });

  it("parses the Reporting API array shape and prefers the envelope url", () => {
    const rows = parseCspReports([
      { type: "csp-violation", url: "https://orderly-eg.vercel.app/dashboard", body: { "violated-directive": "img-src", "blocked-uri": "https://tracker.example/p.png" } },
    ]);
    expect(rows).toEqual([{ directive: "img-src", blockedUri: "https://tracker.example/p.png", documentUrl: "https://orderly-eg.vercel.app/dashboard", disposition: "" }]);
  });

  it("drops entries without a valid directive and non-objects", () => {
    expect(parseCspReports({ "csp-report": { "violated-directive": "not a directive!" } })).toEqual([]);
    expect(parseCspReports({ "csp-report": { "violated-directive": 42 } })).toEqual([]);
    expect(parseCspReports("nope")).toEqual([]);
    expect(parseCspReports(null)).toEqual([]);
    expect(parseCspReports([1, "x", null])).toEqual([]);
  });

  it("truncates long values and bounds the array", () => {
    const many = Array.from({ length: 30 }, () => ({ body: { "violated-directive": "script-src", "blocked-uri": "x".repeat(900) } }));
    const rows = parseCspReports(many);
    expect(rows.length).toBe(10);
    expect(rows[0].blockedUri.length).toBe(500);
  });
});

describe("CSP reporting directives", () => {
  const prod = buildCsp("NONCE123", false);
  it("production advertises both report-to and report-uri at the collector", () => {
    expect(prod).toContain("report-to csp");
    expect(prod).toContain("report-uri /api/csp-report");
  });
});
