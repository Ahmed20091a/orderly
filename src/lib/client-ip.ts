import { isIP } from "node:net";

/**
 * Client identity for rate limiting.
 *
 * A request header is only evidence of the client address if a proxy WE trust
 * wrote it. `x-forwarded-for` coming from the open internet is written by the
 * client, so it is never read unless TRUSTED_PROXY says who sits in front.
 *
 *   TRUSTED_PROXY=none        (default) no header is trusted.
 *   TRUSTED_PROXY=vercel      Vercel overwrites x-real-ip / x-vercel-forwarded-for
 *                             with the connecting address.
 *   TRUSTED_PROXY=cloudflare  cf-connecting-ip. Only safe if the origin accepts
 *                             traffic from Cloudflare only.
 *   TRUSTED_PROXY=hops        N trusted proxies append to x-forwarded-for
 *                             (TRUSTED_PROXY_HOPS=N, default 1). The address N
 *                             entries from the RIGHT is used. Entries to its left
 *                             were supplied by the client and are ignored.
 *
 * Policy when no trusted address exists: the request is attributed to one shared
 * "untrusted-client" identity (see enforceClientLimit): a coarse flood guard with a
 * higher ceiling. Per-account buckets (email, user id, token) still apply with
 * their exact limits, so changing a header never buys extra attempts.
 */
export type ProxyMode = "none" | "vercel" | "cloudflare" | "hops";
export const UNTRUSTED_CLIENT = "untrusted-client";

type HeaderGetter = (name: string) => string | null | undefined;
type Env = Record<string, string | undefined>;

/** Expands an IPv6 address to 8 groups; returns null when it is not valid. */
function expandV6(address: string): string[] | null {
  let text = address.toLowerCase();
  const zone = text.indexOf("%");
  if (zone !== -1) text = text.slice(0, zone);
  const v4 = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const parts = v4[2].split(".").map(Number);
    if (parts.some((n) => n > 255)) return null;
    const hi = ((parts[0] << 8) | parts[1]).toString(16);
    const lo = ((parts[2] << 8) | parts[3]).toString(16);
    text = `${v4[1]}${hi}:${lo}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const groups = halves.length === 1 ? head : [...head, ...Array(missing).fill("0"), ...tail];
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.padStart(4, "0"));
}

/** Canonical form: IPv4 as is, IPv4-mapped IPv6 as IPv4, other IPv6 as its /64 prefix. */
export function normalizeIp(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim().replace(/^\[|\]$/g, "");
  if (!value || value.length > 64) return null;
  const kind = isIP(value);
  if (kind === 4) return value;
  if (kind !== 6) return null;
  const groups = expandV6(value);
  if (!groups) return null;
  if (groups.slice(0, 5).every((g) => g === "0000") && groups[5] === "ffff") {
    const hi = parseInt(groups[6], 16);
    const lo = parseInt(groups[7], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

export function proxyMode(env: Env = process.env): ProxyMode {
  const value = (env.TRUSTED_PROXY ?? "none").trim().toLowerCase();
  return value === "vercel" || value === "cloudflare" || value === "hops" ? value : "none";
}

/** The trusted client address, or null when there is none. */
export function trustedClientIp(get: HeaderGetter, env: Env = process.env): string | null {
  switch (proxyMode(env)) {
    case "vercel":
      return normalizeIp(get("x-real-ip") ?? get("x-vercel-forwarded-for")?.split(",")[0]);
    case "cloudflare":
      return normalizeIp(get("cf-connecting-ip"));
    case "hops": {
      // Strict: the whole value must be a single digit 1-5. parseInt("2abc") would
      // silently accept a garbage setting, so validate the raw string first.
      const rawHops = env.TRUSTED_PROXY_HOPS ?? "1";
      if (!/^[1-5]$/.test(rawHops)) return null;
      const hops = Number.parseInt(rawHops, 10);
      const entries = (get("x-forwarded-for") ?? "")
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);
      if (entries.length < hops) return null;
      return normalizeIp(entries[entries.length - hops]);
    }
    default:
      return null;
  }
}

export function clientIdentity(get: HeaderGetter, env: Env = process.env) {
  const ip = trustedClientIp(get, env);
  return ip ? { identity: ip, trusted: true as const } : { identity: UNTRUSTED_CLIENT, trusted: false as const };
}
