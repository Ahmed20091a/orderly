import { headers } from "next/headers";
import { createHmac } from "node:crypto";
import { serviceRpc, type ServiceRpc } from "@/lib/supabase/server";
import { clientIdentity } from "@/lib/client-ip";
import { resolveRateLimitSalt } from "@/lib/env";

/**
 * Rate limiting. Postgres is the only source of truth for counters.
 *
 * `consume_rate_limit(scope, identity_hash, limit, window)` is one atomic
 * INSERT .. ON CONFLICT DO UPDATE, so every app instance and connection counts
 * against the same row. There is NO in-process fallback: when the database cannot
 * answer (missing service key, network error, RPC error, malformed answer) the
 * request is refused. Counters are keyed per operation (`scope`) and per identity,
 * never shared between operations.
 */
export type RateResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfterSeconds: number; reason: "limited" | "unavailable" };

const SCOPE_PATTERN = /^[a-z0-9:_-]{1,40}$/;

/** HMAC keeps raw IPs and emails out of the table, and out of reach of a rainbow table. */
export function hashIdentity(identity: string, salt = resolveRateLimitSalt()): string {
  return createHmac("sha256", `orderly-rate-limit:${salt}`).update(identity).digest("hex");
}

export async function enforceRateLimit(
  scope: string,
  identity: string,
  limit: number,
  windowMs: number,
  rpc: ServiceRpc = serviceRpc,
): Promise<RateResult> {
  const unavailable: RateResult = { ok: false, retryAfterSeconds: 30, reason: "unavailable" };
  if (!SCOPE_PATTERN.test(scope) || !identity || limit < 1 || windowMs < 1000) return unavailable;

  try {
    const { data, error } = await rpc("consume_rate_limit", {
      p_scope: scope,
      p_identity_hash: hashIdentity(identity),
      p_limit: limit,
      p_window_seconds: Math.max(1, Math.ceil(windowMs / 1000)),
    });
    if (error) return unavailable;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row.allowed !== "boolean") return unavailable;
    if (row.allowed) return { ok: true, remaining: 0 };
    return {
      ok: false,
      retryAfterSeconds: Math.max(1, Number(row.retry_after_seconds) || Math.ceil(windowMs / 1000)),
      reason: "limited",
    };
  } catch {
    return unavailable;
  }
}

/** Per-client limit. Without a trusted address the shared flood guard gets a 10x ceiling. */
export async function enforceClientLimit(
  scope: string,
  limit: number,
  windowMs: number,
  rpc: ServiceRpc = serviceRpc,
): Promise<RateResult> {
  let get: (name: string) => string | null = () => null;
  try {
    const store = await headers();
    get = (name) => store.get(name);
  } catch {
    // no request context: treated as untrusted
  }
  const { identity, trusted } = clientIdentity(get);
  return enforceRateLimit(`${scope}-ip`, identity, trusted ? limit : limit * 10, windowMs, rpc);
}

export function tooMany(result: { retryAfterSeconds: number; reason?: "limited" | "unavailable" }) {
  if (result.reason === "unavailable") {
    return { ok: false as const, error: "الخدمة مشغولة دلوقتي، جرب تاني بعد شوية" };
  }
  return {
    ok: false as const,
    error: `محاولات كثيرة، جرب تاني بعد ${result.retryAfterSeconds} ثانية`,
  };
}
