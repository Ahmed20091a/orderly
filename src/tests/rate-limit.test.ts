import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": "9.9.9.9" }), cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { enforceClientLimit, enforceRateLimit, hashIdentity, tooMany } from "@/lib/rate-limit";
import { serviceRpc, type ServiceRpc } from "@/lib/supabase/server";

type Args = { p_scope: string; p_identity_hash: string; p_limit: number; p_window_seconds: number };

/** A stand-in "database": one shared atomic counter, used by every simulated app instance. */
function fakeDatabase() {
  const rows = new Map<string, number>();
  const calls: Args[] = [];
  const rpc = (async (_name: string, args: Args) => {
    calls.push(args);
    const key = `${args.p_scope}|${args.p_identity_hash}`;
    const used = (rows.get(key) ?? 0) + 1;
    rows.set(key, used);
    return { data: [{ allowed: used <= args.p_limit, retry_after_seconds: used <= args.p_limit ? 0 : 42 }], error: null };
  }) as unknown as ServiceRpc;
  return { rpc, rows, calls };
}

describe("rate limit failure behaviour (fail closed, no local fallback)", () => {
  beforeEach(() => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it("refuses when the service key is missing (real serviceRpc, no env)", async () => {
    const result = await enforceRateLimit("signin-ip", "1.2.3.4", 5, 60_000, serviceRpc);
    expect(result).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("refuses on every call when the key is missing: nothing is counted locally and let through", async () => {
    for (let i = 0; i < 20; i += 1) {
      expect((await enforceRateLimit("signin-ip", "1.2.3.4", 5, 60_000, serviceRpc)).ok).toBe(false);
    }
  });

  it("refuses when the database returns an error", async () => {
    const rpc = (async () => ({ data: null, error: { message: "connection refused" } })) as unknown as ServiceRpc;
    expect(await enforceRateLimit("signup-ip", "x", 5, 60_000, rpc)).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("refuses when the RPC throws (network failure)", async () => {
    const rpc = (async () => {
      throw new Error("ECONNRESET");
    }) as unknown as ServiceRpc;
    expect(await enforceRateLimit("signup-ip", "x", 5, 60_000, rpc)).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it.each([[null], [[]], [[{}]], [[{ allowed: "yes" }]], [{ allowed: 1 }]])("refuses a malformed answer %j", async (data) => {
    const rpc = (async () => ({ data, error: null })) as unknown as ServiceRpc;
    expect((await enforceRateLimit("reset-ip", "x", 5, 60_000, rpc)).ok).toBe(false);
  });

  it("refuses invalid scopes and empty identities before calling the database", async () => {
    const db = fakeDatabase();
    expect((await enforceRateLimit("Bad Scope!", "x", 5, 60_000, db.rpc)).ok).toBe(false);
    expect((await enforceRateLimit("ok", "", 5, 60_000, db.rpc)).ok).toBe(false);
    expect(db.calls).toHaveLength(0);
  });

  it("the unavailable message differs from the 'too many attempts' message", () => {
    expect(tooMany({ retryAfterSeconds: 30, reason: "unavailable" }).error).not.toContain("30");
    expect(tooMany({ retryAfterSeconds: 30, reason: "limited" }).error).toContain("30");
  });

  it("source has no in-process counter: no Map, no rateLimit export, no failClosed switch", () => {
    const source = readFileSync("src/lib/rate-limit.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(source).not.toMatch(/new Map|new WeakMap|buckets/);
    expect(source).not.toMatch(/export function rateLimit\b/);
    expect(source).not.toMatch(/failClosed/);
  });
});

describe("rate limit keys and multiple app instances", () => {
  it("separates keys by operation and identity, and never sends the raw identity", async () => {
    const db = fakeDatabase();
    await enforceRateLimit("signin-ip", "203.0.113.7", 5, 60_000, db.rpc);
    await enforceRateLimit("signup-ip", "203.0.113.7", 5, 60_000, db.rpc);
    await enforceRateLimit("signin-ip", "203.0.113.8", 5, 60_000, db.rpc);
    expect(db.rows.size).toBe(3);
    expect(JSON.stringify(db.calls)).not.toContain("203.0.113");
    expect(db.calls[0].p_identity_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(db.calls[0].p_identity_hash).toBe(hashIdentity("203.0.113.7"));
  });

  it("three app instances sharing one database share one counter", async () => {
    const db = fakeDatabase();
    const instances = [db.rpc, db.rpc, db.rpc];
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => enforceRateLimit("signin-ip", "ip", 12, 60_000, instances[i % 3])));
    expect(results.filter((r) => r.ok)).toHaveLength(12);
  });

  it("without a trusted proxy all clients share the flood-guard bucket with a 10x ceiling", async () => {
    delete process.env.TRUSTED_PROXY;
    const db = fakeDatabase();
    await enforceClientLimit("signin", 8, 60_000, db.rpc);
    expect(db.calls[0].p_limit).toBe(80);
    expect(db.calls[0].p_identity_hash).toBe(hashIdentity("untrusted-client"));
  });

  it("with a trusted proxy the real client address is the key with the exact limit", async () => {
    process.env.TRUSTED_PROXY = "hops";
    process.env.TRUSTED_PROXY_HOPS = "1";
    const db = fakeDatabase();
    await enforceClientLimit("signin", 8, 60_000, db.rpc);
    expect(db.calls[0].p_limit).toBe(8);
    expect(db.calls[0].p_identity_hash).toBe(hashIdentity("9.9.9.9"));
    delete process.env.TRUSTED_PROXY;
    delete process.env.TRUSTED_PROXY_HOPS;
  });
});

describe("sensitive server actions fail closed when the limiter cannot answer", () => {
  it("signInAction does not touch Supabase Auth when the database limiter is unreachable", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const signIn = vi.fn();
    vi.resetModules();
    vi.doMock("@/lib/supabase/server", async () => {
      const real = await vi.importActual<typeof import("@/lib/supabase/server")>("@/lib/supabase/server");
      return { ...real, supabaseServer: async () => ({ auth: { signInWithPassword: signIn } }) };
    });
    const { signInAction } = await import("@/app/actions/auth");
    const result = await signInAction("a@b.co", "password123");
    expect(result.ok).toBe(false);
    expect(signIn).not.toHaveBeenCalled();
    vi.doUnmock("@/lib/supabase/server");
  });

  it("signUpAction and claimAdminAction also stop before any account or admin work", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const touched = vi.fn();
    vi.resetModules();
    vi.doMock("@/lib/supabase/server", async () => {
      const real = await vi.importActual<typeof import("@/lib/supabase/server")>("@/lib/supabase/server");
      return { ...real, supabaseServer: async () => { touched(); return { auth: { signUp: touched, getUser: touched } }; } };
    });
    const auth = await import("@/app/actions/auth");
    const admin = await import("@/app/actions/admin");
    const up = await auth.signUpAction({ email: "a@b.co", password: "password123", storeName: "متجر", ownerName: "أحمد", phone: "01012345678" });
    const claim = await admin.claimAdminAction("a".repeat(40));
    expect(up.ok).toBe(false);
    expect(claim.ok).toBe(false);
    expect(touched).not.toHaveBeenCalled();
    vi.doUnmock("@/lib/supabase/server");
  });
});
