import { describe, expect, it } from "vitest";
import { VISITOR_SUBJECT, buildVisitorMail, cleanPath, deviceType, isBot, referrerHost, skipPath } from "@/lib/visitor-notify";

describe("visitor notification helpers", () => {
  it("filters bots and empty agents", () => {
    expect(isBot(null)).toBe(true);
    expect(isBot("Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/120 Safari/537.36")).toBe(true);
    expect(isBot("Googlebot/2.1 (+http://www.google.com/bot.html) Mozilla/5.0")).toBe(true);
    expect(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1")).toBe(false);
  });
  it("device type is coarse", () => {
    expect(deviceType("Mozilla/5.0 (Linux; Android 14; Pixel) Mobile Safari")).toBe("موبايل");
    expect(deviceType("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120")).toBe("كمبيوتر");
  });
  it("accepts only clean same-site paths and drops the query", () => {
    expect(cleanPath("/s/paytest3?x=1#y")).toBe("/s/paytest3");
    expect(cleanPath("//evil.example")).toBeNull();
    expect(cleanPath("https://evil.example/")).toBeNull();
    expect(cleanPath("/a<b")).toBeNull();
    expect(cleanPath("/" + "a".repeat(200))).toBeNull();
    expect(cleanPath(5)).toBeNull();
  });
  it("keeps only the referrer hostname", () => {
    expect(referrerHost("https://www.google.com/search?q=secret", "orderly-eg.vercel.app")).toBe("www.google.com");
    expect(referrerHost("https://orderly-eg.vercel.app/login", "orderly-eg.vercel.app")).toBe("مباشر");
    expect(referrerHost("", null)).toBe("مباشر");
    expect(referrerHost("nonsense", null)).toBe("مباشر");
  });
  it("skips private areas", () => {
    for (const p of ["/admin", "/admin/help", "/dashboard/orders/1", "/api/x"]) expect(skipPath(p)).toBe(true);
    for (const p of ["/", "/s/paytest3", "/login"]) expect(skipPath(p)).toBe(false);
  });
  it("mail has the subject prefix, no IP or user agent, and the off switch", () => {
    const m = buildVisitorMail({ path: "/", referrer: "مباشر", device: "موبايل", country: "EG", at: new Date("2026-12-02T06:00:00Z") });
    expect(m.subject).toBe(VISITOR_SUBJECT);
    expect(m.subject.startsWith("Orderly: زائر جديد")).toBe(true);
    expect(m.text).toContain("VISITOR_NOTIFY=off");
    expect(m.text).not.toMatch(/\d+\.\d+\.\d+\.\d+|Mozilla/);
    expect(buildVisitorMail({ path: "/", referrer: "x", device: "y", country: "<script>", at: new Date() }).text).toContain("غير معروف");
  });
});
