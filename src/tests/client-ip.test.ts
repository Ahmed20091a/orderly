import { describe, expect, it } from "vitest";
import { clientIdentity, normalizeIp, proxyMode, trustedClientIp, UNTRUSTED_CLIENT } from "@/lib/client-ip";

const headers = (h: Record<string, string>) => (name: string) => h[name.toLowerCase()] ?? null;

describe("client address policy (header spoofing)", () => {
  it("default mode trusts no header at all", () => {
    for (const forged of ["1.1.1.1", "2.2.2.2", "3.3.3.3, 4.4.4.4"]) {
      const id = clientIdentity(headers({ "x-forwarded-for": forged, "x-real-ip": "5.5.5.5", "cf-connecting-ip": "6.6.6.6" }), {});
      expect(id).toEqual({ identity: UNTRUSTED_CLIENT, trusted: false });
    }
  });

  it("changing x-forwarded-for does not change the identity in default mode", () => {
    const seen = new Set(Array.from({ length: 50 }, (_, i) => clientIdentity(headers({ "x-forwarded-for": `10.0.0.${i}` }), {}).identity));
    expect(seen.size).toBe(1);
  });

  it("hops mode uses only the entry appended by the trusted proxy (counted from the right)", () => {
    const env = { TRUSTED_PROXY: "hops", TRUSTED_PROXY_HOPS: "1" };
    const real = headers({ "x-forwarded-for": "198.51.100.9" });
    const spoofed = headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8, 198.51.100.9" });
    expect(trustedClientIp(real, env)).toBe("198.51.100.9");
    expect(trustedClientIp(spoofed, env)).toBe("198.51.100.9");
  });

  it("hops mode with two proxies skips the proxy's own address", () => {
    const env = { TRUSTED_PROXY: "hops", TRUSTED_PROXY_HOPS: "2" };
    expect(trustedClientIp(headers({ "x-forwarded-for": "forged, 198.51.100.9, 10.1.1.1" }), env)).toBe("198.51.100.9");
    expect(trustedClientIp(headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 3.3.3.3, 198.51.100.9, 10.1.1.1" }), env)).toBe("198.51.100.9");
  });

  it("hops mode with fewer entries than hops (header missing or stripped) is untrusted", () => {
    const env = { TRUSTED_PROXY: "hops", TRUSTED_PROXY_HOPS: "2" };
    expect(trustedClientIp(headers({}), env)).toBeNull();
    expect(trustedClientIp(headers({ "x-forwarded-for": "198.51.100.9" }), env)).toBeNull();
  });

  it("invalid hop counts and garbage addresses are untrusted", () => {
    for (const hops of ["0", "-1", "abc", "9", ""]) {
      expect(trustedClientIp(headers({ "x-forwarded-for": "1.1.1.1" }), { TRUSTED_PROXY: "hops", TRUSTED_PROXY_HOPS: hops })).toBeNull();
    }
    expect(trustedClientIp(headers({ "x-forwarded-for": "not-an-ip" }), { TRUSTED_PROXY: "hops" })).toBeNull();
    expect(trustedClientIp(headers({ "x-forwarded-for": "1.1.1.1:80" }), { TRUSTED_PROXY: "hops" })).toBeNull();
    expect(trustedClientIp(headers({ "x-forwarded-for": "<script>" }), { TRUSTED_PROXY: "hops" })).toBeNull();
  });

  it("vercel and cloudflare modes read only their own headers", () => {
    expect(trustedClientIp(headers({ "x-real-ip": "198.51.100.1", "x-forwarded-for": "6.6.6.6", "cf-connecting-ip": "7.7.7.7" }), { TRUSTED_PROXY: "vercel" })).toBe("198.51.100.1");
    expect(trustedClientIp(headers({ "cf-connecting-ip": "198.51.100.2", "x-forwarded-for": "6.6.6.6", "x-real-ip": "8.8.8.8" }), { TRUSTED_PROXY: "cloudflare" })).toBe("198.51.100.2");
    expect(trustedClientIp(headers({ "x-forwarded-for": "6.6.6.6" }), { TRUSTED_PROXY: "cloudflare" })).toBeNull();
  });

  it("unknown TRUSTED_PROXY values fall back to none", () => {
    expect(proxyMode({ TRUSTED_PROXY: "anything" })).toBe("none");
    expect(proxyMode({})).toBe("none");
  });

  it("IPv6 clients are bucketed by /64 so rotating the low bits does not bypass limits", () => {
    const a = normalizeIp("2001:db8:1:2:aaaa:bbbb:cccc:1");
    const b = normalizeIp("2001:db8:1:2:1111:2222:3333:4444");
    const c = normalizeIp("2001:db8:1:3::1");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toBe("2001:0db8:0001:0002::/64");
  });

  it("IPv4-mapped IPv6 maps to the IPv4 address; brackets are stripped", () => {
    expect(normalizeIp("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(normalizeIp("[2001:db8::1]")).toBe("2001:0db8:0000:0000::/64");
    expect(normalizeIp("::1")).toBe("0000:0000:0000:0000::/64");
  });
});

describe("client address policy (round-3 edge cases)", () => {
  it("TRUSTED_PROXY_HOPS accepts only a bare digit 1-5, never a parseable prefix", () => {
    for (const bad of ["2abc", "2x", " 2", "2 ", "1.0", "+2", "05", "٣", "-0", "6"]) {
      expect(trustedClientIp(headers({ "x-forwarded-for": "198.51.100.9" }), { TRUSTED_PROXY: "hops", TRUSTED_PROXY_HOPS: bad })).toBeNull();
    }
    expect(trustedClientIp(headers({ "x-forwarded-for": "198.51.100.9" }), { TRUSTED_PROXY: "hops", TRUSTED_PROXY_HOPS: "1" })).toBe("198.51.100.9");
  });

  it("hops mode at the 5-proxy boundary works and a sixth entry is treated as spoofable", () => {
    const env = { TRUSTED_PROXY: "hops", TRUSTED_PROXY_HOPS: "5" };
    expect(trustedClientIp(headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 3.3.3.3, 4.4.4.4, 198.51.100.9" }), env)).toBe("1.1.1.1");
    expect(trustedClientIp(headers({ "x-forwarded-for": "1.1.1.1, 2.2.2.2, 3.3.3.3, 4.4.4.4" }), env)).toBeNull();
  });

  it("IPv4-mapped IPv6 edge forms all normalize to the same IPv4 identity", () => {
    // dotted, uppercase, bracketed, and pure-hex forms of the same mapped address
    expect(normalizeIp("::FFFF:203.0.113.5")).toBe("203.0.113.5");
    expect(normalizeIp("[::ffff:203.0.113.5]")).toBe("203.0.113.5");
    expect(normalizeIp("::ffff:cb00:7105")).toBe("203.0.113.5");
    expect(normalizeIp("0:0:0:0:0:ffff:203.0.113.5")).toBe("203.0.113.5");
    // near-misses must NOT map: not enough zeros before ffff, or ffff in the wrong group
    expect(normalizeIp("::fffe:203.0.113.5")).not.toBe("203.0.113.5");
    expect(normalizeIp("1::ffff:203.0.113.5")).not.toBe("203.0.113.5");
  });

  it("cloudflare mode ignores every non-CF header and rejects garbage cf values", () => {
    const env = { TRUSTED_PROXY: "cloudflare" };
    expect(trustedClientIp(headers({ "x-real-ip": "6.6.6.6", "x-forwarded-for": "7.7.7.7" }), env)).toBeNull();
    expect(trustedClientIp(headers({ "cf-connecting-ip": "198.51.100.2:443" }), env)).toBeNull();
    expect(trustedClientIp(headers({ "cf-connecting-ip": "not-an-ip" }), env)).toBeNull();
    expect(trustedClientIp(headers({ "cf-connecting-ip": "::ffff:203.0.113.5" }), env)).toBe("203.0.113.5");
  });
});
