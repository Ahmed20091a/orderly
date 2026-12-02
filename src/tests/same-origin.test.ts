import { describe, expect, it } from "vitest";
import { sameOrigin } from "@/app/api/gateways/guard";

function req(url: string, headers: Record<string, string>) {
  return new Request(url, { method: "POST", headers });
}

describe("sameOrigin (scheme + host + port)", () => {
  const url = "https://orderly-eg.vercel.app/api/help";
  const host = "orderly-eg.vercel.app";
  it("accepts the exact origin", () => {
    expect(sameOrigin(req(url, { origin: "https://orderly-eg.vercel.app", host }))).toBe(true);
    expect(sameOrigin(req(url, { origin: "https://orderly-eg.vercel.app", host, "sec-fetch-site": "same-origin" }))).toBe(true);
  });
  it("rejects a scheme mismatch", () => {
    expect(sameOrigin(req(url, { origin: "http://orderly-eg.vercel.app", host }))).toBe(false);
  });
  it("rejects a different host or port", () => {
    expect(sameOrigin(req(url, { origin: "https://evil.example", host }))).toBe(false);
    expect(sameOrigin(req(url, { origin: "https://orderly-eg.vercel.app:8443", host }))).toBe(false);
    expect(sameOrigin(req(url, { origin: "https://orderly-eg.vercel.app.evil.example", host }))).toBe(false);
  });
  it("rejects missing or malformed origin and missing host", () => {
    expect(sameOrigin(req(url, { host }))).toBe(false);
    expect(sameOrigin(req(url, { origin: "not a url", host }))).toBe(false);
    expect(sameOrigin(req(url, { origin: "null", host }))).toBe(false);
    expect(sameOrigin(req(url, { origin: "https://orderly-eg.vercel.app" }))).toBe(false);
  });
  it("rejects cross-site and same-site fetch metadata", () => {
    expect(sameOrigin(req(url, { origin: "https://orderly-eg.vercel.app", host, "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(sameOrigin(req(url, { origin: "https://orderly-eg.vercel.app", host, "sec-fetch-site": "same-site" }))).toBe(false);
  });
});
