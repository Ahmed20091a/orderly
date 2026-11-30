import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { assertMode, resolveMode, type ModeEnv } from "@/lib/mode";
import { assertProductionEnv } from "@/lib/env";
import { isAllowedAuditEntry, sanitizeAuditDetails } from "@/lib/audit-details";

const URL_OK = "https://abcdefgh.supabase.co";
const KEY = "anon-key-value";
const SERVICE = "service-key-value";
const SALT = "f3a9c1d27b8e4a6059d1c3e7b2a48f60e91d5c7a3b8f2046";
const mode = (e: ModeEnv) => {
  const r = resolveMode(e);
  return r.ok ? r.mode : `refused: ${r.problem}`;
};

describe("run mode: every environment combination", () => {
  const prod = { NODE_ENV: "production" };
  it("production + explicit demo + no Supabase variables = demo", () => {
    expect(mode({ ...prod, NEXT_PUBLIC_DEMO_MODE: "true" })).toBe("demo");
  });
  it("production + NO flag + NO Supabase variables is refused (no automatic demo)", () => {
    expect(mode({ ...prod })).toMatch(/refused/);
    expect(mode({ ...prod, NEXT_PUBLIC_DEMO_MODE: "" })).toMatch(/refused/);
    expect(mode({ ...prod, NEXT_PUBLIC_DEMO_MODE: "false" })).toMatch(/refused/);
  });
  it("production + URL without anon key (or the reverse) is refused, with or without the demo flag", () => {
    expect(mode({ ...prod, NEXT_PUBLIC_SUPABASE_URL: URL_OK })).toMatch(/set together/);
    expect(mode({ ...prod, NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY })).toMatch(/set together/);
    expect(mode({ ...prod, NEXT_PUBLIC_DEMO_MODE: "false", NEXT_PUBLIC_SUPABASE_URL: URL_OK })).toMatch(/set together/);
    expect(mode({ ...prod, NEXT_PUBLIC_DEMO_MODE: "true", NEXT_PUBLIC_SUPABASE_URL: URL_OK })).toMatch(/must not be combined/);
    expect(mode({ ...prod, NEXT_PUBLIC_DEMO_MODE: "true", NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY })).toMatch(/must not be combined/);
  });
  it("whitespace-only values count as missing", () => {
    expect(mode({ ...prod, NEXT_PUBLIC_SUPABASE_URL: "   ", NEXT_PUBLIC_SUPABASE_ANON_KEY: "  " })).toMatch(/refused/);
    expect(mode({ ...prod, NEXT_PUBLIC_SUPABASE_URL: URL_OK, NEXT_PUBLIC_SUPABASE_ANON_KEY: "  " })).toMatch(/set together/);
  });
  it("production + complete valid Supabase pair = supabase", () => {
    expect(mode({ ...prod, NEXT_PUBLIC_SUPABASE_URL: URL_OK, NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY })).toBe("supabase");
    expect(mode({ ...prod, NEXT_PUBLIC_DEMO_MODE: "false", NEXT_PUBLIC_SUPABASE_URL: URL_OK, NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY })).toBe("supabase");
  });
  it("a Supabase URL must be https and parseable", () => {
    expect(mode({ ...prod, NEXT_PUBLIC_SUPABASE_URL: "http://x.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY })).toMatch(/https/);
    expect(mode({ ...prod, NEXT_PUBLIC_SUPABASE_URL: "not a url", NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY })).toMatch(/https/);
  });
  it("demo is never combined with Supabase variables, even the server-only service key", () => {
    expect(mode({ ...prod, NEXT_PUBLIC_DEMO_MODE: "true", NEXT_PUBLIC_SUPABASE_URL: URL_OK, NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY })).toMatch(/must not be combined/);
    expect(mode({ ...prod, NEXT_PUBLIC_DEMO_MODE: "true", SUPABASE_SERVICE_ROLE_KEY: SERVICE })).toMatch(/must not be combined/);
    expect(mode({ NODE_ENV: "development", NEXT_PUBLIC_DEMO_MODE: "true", NEXT_PUBLIC_SUPABASE_URL: URL_OK, NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY })).toMatch(/must not be combined/);
  });
  it("invalid flag values are refused (no TRUE, 1, yes, typos)", () => {
    for (const v of ["TRUE", "1", "yes", "on", "tru", "True"]) expect(mode({ ...prod, NEXT_PUBLIC_DEMO_MODE: v })).toMatch(/exactly/);
  });
  it("outside production: empty env falls back to demo, partial pairs are still refused", () => {
    expect(mode({ NODE_ENV: "development" })).toBe("demo");
    expect(mode({ NODE_ENV: "test" })).toBe("demo");
    expect(mode({})).toBe("demo");
    expect(mode({ NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: URL_OK })).toMatch(/set together/);
    expect(mode({ NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY })).toMatch(/set together/);
    expect(mode({ NODE_ENV: "development", SUPABASE_SERVICE_ROLE_KEY: SERVICE })).toMatch(/refused/);
  });
  it("assertMode throws with a clear message and returns the mode otherwise", () => {
    expect(() => assertMode({ ...prod })).toThrow(/Refusing to run/);
    expect(assertMode({ ...prod, NEXT_PUBLIC_DEMO_MODE: "true" })).toBe("demo");
  });
});

describe("startup check (assertProductionEnv) with the mode policy", () => {
  const full = { NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: URL_OK, NEXT_PUBLIC_SUPABASE_ANON_KEY: KEY, SUPABASE_SERVICE_ROLE_KEY: SERVICE, RATE_LIMIT_SALT: SALT };
  it("explicit demo starts without salt or service key", () => {
    expect(() => assertProductionEnv({ NODE_ENV: "production", NEXT_PUBLIC_DEMO_MODE: "true" })).not.toThrow();
  });
  it("production without the demo flag and without Supabase settings refuses to start", () => {
    expect(() => assertProductionEnv({ NODE_ENV: "production" })).toThrow(/Refusing to start.*never falls back to demo/);
  });
  it("incomplete Supabase pair refuses to start", () => {
    expect(() => assertProductionEnv({ ...full, NEXT_PUBLIC_SUPABASE_ANON_KEY: undefined })).toThrow(/set together/);
    expect(() => assertProductionEnv({ ...full, NEXT_PUBLIC_SUPABASE_URL: undefined })).toThrow(/set together/);
  });
  it("demo flag plus Supabase settings refuses to start", () => {
    expect(() => assertProductionEnv({ ...full, NEXT_PUBLIC_DEMO_MODE: "true" })).toThrow(/must not be combined/);
  });
  it("complete production config still passes, and still needs the salt and service key (round 3 intact)", () => {
    expect(() => assertProductionEnv(full)).not.toThrow();
    expect(() => assertProductionEnv({ ...full, RATE_LIMIT_SALT: undefined })).toThrow(/RATE_LIMIT_SALT/);
    expect(() => assertProductionEnv({ ...full, RATE_LIMIT_SALT: "short" })).toThrow(/RATE_LIMIT_SALT/);
    expect(() => assertProductionEnv({ ...full, SUPABASE_SERVICE_ROLE_KEY: undefined })).toThrow(/SERVICE_ROLE/);
  });
  it("non-production is never blocked by the startup check", () => {
    expect(() => assertProductionEnv({ NODE_ENV: "development" })).not.toThrow();
  });
});

describe("source guards for the mode policy", () => {
  it("config.ts has no automatic demo from empty Supabase variables", () => {
    const src = readFileSync("src/lib/config.ts", "utf8");
    expect(src).not.toMatch(/SUPABASE_URL === ""/);
    expect(src).toMatch(/assertMode/);
    expect(src).toMatch(/process\.env\.NEXT_PUBLIC_DEMO_MODE/);
  });
  it(".env.example documents the explicit flag", () => {
    expect(readFileSync(".env.example", "utf8")).toMatch(/NEXT_PUBLIC_DEMO_MODE/);
  });
});

describe("audit details: empty object rejected (TypeScript)", () => {
  const actions = ["admin.bootstrap", "admin.signed_in", "settings.updated", "seller.status_changed", "audit.purged"];
  it("{} is rejected for every action", () => {
    for (const a of actions) expect(isAllowedAuditEntry(a, {})).toBe(false);
  });
  it("sanitize returns null when nothing valid is left", () => {
    for (const a of actions) expect(sanitizeAuditDetails(a, {})).toBeNull();
    expect(sanitizeAuditDetails("settings.updated", { freePlanMonthlyOrders: 99999 })).toBeNull();
    expect(sanitizeAuditDetails("seller.status_changed", { note: "x" })).toBeNull();
  });
  it("valid details are still accepted", () => {
    expect(isAllowedAuditEntry("admin.bootstrap", { method: "bootstrap_token" })).toBe(true);
    expect(isAllowedAuditEntry("settings.updated", { freePlanMonthlyOrders: 10 })).toBe(true);
    expect(isAllowedAuditEntry("seller.status_changed", { status: "active" })).toBe(true);
    expect(isAllowedAuditEntry("audit.purged", { removed: 0 })).toBe(true);
    expect(sanitizeAuditDetails("settings.updated", { freePlanMonthlyOrders: 20, maintenanceMode: false })).toEqual({ freePlanMonthlyOrders: 20, maintenanceMode: false });
  });
  it("SQL migration 0006 rejects an empty object and keeps the action list", () => {
    const sql = readFileSync("supabase/migrations/0006_round4_audit_nonempty.sql", "utf8");
    expect(sql).toMatch(/new\.details = '\{\}'::jsonb/);
    for (const a of actions.filter((x) => x !== "admin.signed_in")) expect(sql).toContain(`'${a}'`);
    const latest = readFileSync("supabase/migrations/0040_admin_signin_audit.sql", "utf8");
    expect(latest).toMatch(/new\.details = '\{\}'::jsonb/);
    for (const a of actions) expect(latest).toContain(`'${a}'`);
  });
});
