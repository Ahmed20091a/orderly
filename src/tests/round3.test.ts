import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import limits from "@/lib/limits.json";
import {
  FREE_PLAN_MAX, FREE_PLAN_MIN, MAX_ORDER_TOTAL, NUMERIC_12_2_MAX_CENTS, orderTotal, orderTotalCents, sumMoney, toCents, uiTotal,
} from "@/lib/limits";
import { orderInputSchema, platformSettingsSchema } from "@/lib/validation";
import { AUDIT_ALLOWLIST, isAllowedAuditEntry, sanitizeAuditDetails } from "@/lib/audit-details";
import { assertProductionEnv, resolveRateLimitSalt, saltProblem } from "@/lib/env";
import { hashIdentity } from "@/lib/rate-limit";
import { demoStore } from "@/lib/demo/store";

const goodSalt = "9f3a7c1e5b2d4a6c8e0f1b3d5a7c9e2f4b6d8a0c";
const baseOrder = {
  customerName: "منى علي", customerPhone: "01012345678", channel: "whatsapp" as const,
  paymentMethod: "cash" as const, paymentStatus: "unpaid" as const, deliveryStatus: "pending" as const,
};

describe("RATE_LIMIT_SALT policy", () => {
  it("rejects missing, short, repeated and placeholder values", () => {
    for (const bad of [undefined, "", "   ", "short", "a".repeat(40), "abcabcabcabcabcabcabcabcabcabcabc", "changeme-changeme-changeme-123456789", "your-random-salt-here-0123456789abcdef", "password1234567890password1234567890", "x".repeat(31)]) {
      expect(saltProblem(bad as string | undefined)).not.toBeNull();
    }
  });
  it("accepts a random 32+ char value", () => {
    expect(saltProblem(goodSalt)).toBeNull();
    expect(saltProblem("a3f9c0de51b7482aa6d1e07c93b5f28e4d60a1b7c29e8f35")).toBeNull();
  });
  it("production throws when the salt is missing or weak", () => {
    expect(() => resolveRateLimitSalt({ NODE_ENV: "production" })).toThrow(/missing/);
    expect(() => resolveRateLimitSalt({ NODE_ENV: "production", RATE_LIMIT_SALT: "weak" })).toThrow(/at least 32/);
    expect(resolveRateLimitSalt({ NODE_ENV: "production", RATE_LIMIT_SALT: goodSalt })).toBe(goodSalt);
  });
  it("outside production a missing salt is a random per-process value, never a fixed default", () => {
    const a = resolveRateLimitSalt({ NODE_ENV: "development" });
    expect(saltProblem(a)).toBeNull();
    expect(a).toBe(resolveRateLimitSalt({ NODE_ENV: "test" }));
    const src = readFileSync("src/lib/env.ts", "utf8") + readFileSync("src/lib/rate-limit.ts", "utf8");
    expect(src).not.toMatch(/RATE_LIMIT_SALT\s*(\?\?|\|\|)\s*["'`]/);
  });
  it("a weak value set explicitly is refused even in development", () => {
    expect(() => resolveRateLimitSalt({ NODE_ENV: "development", RATE_LIMIT_SALT: "weak" })).toThrow();
  });
  it("hashIdentity fails (so every limiter fails closed) with a weak salt, and differs per salt", () => {
    expect(() => hashIdentity("1.2.3.4", resolveRateLimitSalt({ NODE_ENV: "production", RATE_LIMIT_SALT: "weak" }))).toThrow();
    expect(hashIdentity("1.2.3.4", goodSalt)).not.toBe(hashIdentity("1.2.3.4", goodSalt + "x"));
  });
  it("startup check: Supabase mode in production refuses a bad salt; demo build needs none", () => {
    const supa = { NODE_ENV: "production", NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "k", SUPABASE_SERVICE_ROLE_KEY: "s" };
    expect(() => assertProductionEnv({ ...supa })).toThrow(/RATE_LIMIT_SALT/);
    expect(() => assertProductionEnv({ ...supa, RATE_LIMIT_SALT: "weak" })).toThrow(/32/);
    expect(() => assertProductionEnv({ ...supa, RATE_LIMIT_SALT: goodSalt, SUPABASE_SERVICE_ROLE_KEY: "" })).toThrow(/SERVICE_ROLE/);
    expect(() => assertProductionEnv({ ...supa, RATE_LIMIT_SALT: goodSalt })).not.toThrow();
    expect(() => assertProductionEnv({ NODE_ENV: "production", NEXT_PUBLIC_DEMO_MODE: "true" })).not.toThrow();
    expect(() => assertProductionEnv({ NODE_ENV: "development", ...{ NEXT_PUBLIC_SUPABASE_URL: "u", NEXT_PUBLIC_SUPABASE_ANON_KEY: "k" } })).not.toThrow();
  });
  it("instrumentation hook is wired", () => {
    expect(readFileSync("src/instrumentation.ts", "utf8")).toContain("assertProductionEnv");
  });
});

describe("free plan limit: one range across Zod, form and SQL", () => {
  const parse = (v: unknown) => platformSettingsSchema.safeParse({ platformName: "Orderly", freePlanMonthlyOrders: v, supportWhatsapp: "", maintenanceMode: false });
  it("boundaries", () => {
    expect(parse(FREE_PLAN_MIN).success).toBe(true);
    expect(parse(FREE_PLAN_MAX).success).toBe(true);
    for (const bad of [0, -1, FREE_PLAN_MAX + 1, 100000, 1.5, "abc"]) expect(parse(bad).success).toBe(false);
  });
  it("matches the SQL constants and limits.json", () => {
    const sql = readFileSync("supabase/migrations/0005_round3_hardening.sql", "utf8");
    expect(sql).toMatch(new RegExp(`free_plan_limit_max\\(\\) returns integer\\s+language sql immutable as \\$\\$ select ${limits.freePlanMonthlyOrdersMax} \\$\\$`));
    expect(sql).toMatch(new RegExp(`free_plan_limit_min\\(\\) returns integer\\s+language sql immutable as \\$\\$ select ${limits.freePlanMonthlyOrdersMin} \\$\\$`));
    expect(sql).toContain(`between 1 and ${limits.freePlanMonthlyOrdersMax}`);
    expect(sql).toMatch(new RegExp(`max_order_total\\(\\) returns numeric\\s+language sql immutable as \\$\\$ select ${limits.maxOrderTotal}::numeric`));
    expect(sql).toContain(`price <= ${limits.maxItemPrice}`);
    expect(sql).toContain(`total <= ${limits.maxOrderTotal}`);
    expect(sql).toContain(`qty > ${limits.maxItemQuantity}`);
  });
  it("the admin form input carries the same min and max", () => {
    const page = readFileSync("src/app/admin/(panel)/settings/page.tsx", "utf8");
    expect(page).toContain("min={FREE_PLAN_MIN}");
    expect(page).toContain("max={FREE_PLAN_MAX}");
  });
  it("the old 100000 Zod limit is gone", () => {
    expect(readFileSync("src/lib/validation.ts", "utf8")).not.toContain("100000)");
  });
});

describe("order total: exact money and the numeric(12,2) ceiling", () => {
  it("the cap fits numeric(12,2) with a wide margin, even for 100 lines", () => {
    expect(MAX_ORDER_TOTAL * 100).toBeLessThan(NUMERIC_12_2_MAX_CENTS / 50);
  });
  it("cents arithmetic has no floating-point drift", () => {
    expect(0.1 * 3 + 0.2 * 3).not.toBe(0.9);
    expect(orderTotal([{ quantity: 3, price: 0.1 }, { quantity: 3, price: 0.2 }])).toBe(0.9);
    expect(orderTotal([{ quantity: 3, price: 19.99 }])).toBe(59.97);
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(uiTotal([{ quantity: "3", price: "1.1" }])).toBe(3.3);
  });
  it("prices with a third decimal are not exact money", () => {
    expect(toCents(1.005)).toBeNull();
    expect(toCents(-1)).toBeNull();
    expect(toCents(Number.NaN)).toBeNull();
    expect(toCents(10.5)).toBe(1050);
    expect(orderTotalCents([{ quantity: 1, price: 0.001 }])).toBeNull();
  });
  it("the Zod/DB conflict is closed: 50 lines at the old per-field maxima are now refused", () => {
    const items = Array.from({ length: 50 }, (_, i) => ({ name: `s${i}`, quantity: 9999, price: 1_000_000 }));
    expect(50 * 9999 * 1_000_000).toBeGreaterThan(9_999_999_999.99); // what used to overflow numeric(12,2)
    const r = orderInputSchema.safeParse({ ...baseOrder, items });
    expect(r.success).toBe(false);
  });
  it("accepts the largest legal order and refuses one cent more than the cap", () => {
    expect(orderInputSchema.safeParse({ ...baseOrder, items: [{ name: "a", quantity: 9999, price: 10000 }] }).success).toBe(true);
    expect(orderInputSchema.safeParse({ ...baseOrder, items: [{ name: "a", quantity: 1, price: 1_000_000 }, { name: "b", quantity: 99, price: 1_000_000 }, { name: "c", quantity: 1, price: 0.01 }] }).success).toBe(false);
    expect(orderInputSchema.safeParse({ ...baseOrder, items: [{ name: "a", quantity: 100, price: 1_000_000 }] }).success).toBe(true);
    expect(orderInputSchema.safeParse({ ...baseOrder, items: [{ name: "a", quantity: 100, price: 1_000_000 }, { name: "b", quantity: 1, price: 0.01 }] }).success).toBe(false);
  });
  it("per-field limits and decimals", () => {
    const one = (q: number, p: number) => orderInputSchema.safeParse({ ...baseOrder, items: [{ name: "a", quantity: q, price: p }] }).success;
    expect(one(10000, 1)).toBe(false);
    expect(one(1, 1_000_001)).toBe(false);
    expect(one(1, 1.005)).toBe(false);
    expect(one(1.5, 1)).toBe(false);
    expect(one(1, 12.34)).toBe(true);
  });
  it("demo store uses exact totals and refuses over-limit orders", () => {
    demoStore.signIn("demo@orderly.app", "demo1234");
    const ok = demoStore.createOrder({ ...baseOrder, notes: "", customerAddress: "", items: [{ name: "a", quantity: 3, price: 0.1 }, { name: "b", quantity: 3, price: 0.2 }] });
    expect("order" in ok && ok.order.total).toBe(0.9);
    const big = demoStore.createOrder({ ...baseOrder, notes: "", customerAddress: "", items: Array.from({ length: 50 }, (_, i) => ({ name: `s${i}`, quantity: 9999, price: 1_000_000 })) });
    expect("error" in big).toBe(true);
  });
});

describe("audit log allowlist (TypeScript mirror)", () => {
  it("accepts only listed actions, keys and value shapes", () => {
    expect(isAllowedAuditEntry("settings.updated", { freePlanMonthlyOrders: 10, maintenanceMode: true })).toBe(true);
    expect(isAllowedAuditEntry("seller.status_changed", { status: "suspended" })).toBe(true);
    expect(isAllowedAuditEntry("seller.status_changed", { status: "john@x.com" })).toBe(false);
    expect(isAllowedAuditEntry("seller.status_changed", { note: "call 0101 234 5678" })).toBe(false);
    expect(isAllowedAuditEntry("settings.updated", { freePlanMonthlyOrders: "10" })).toBe(false);
    expect(isAllowedAuditEntry("settings.updated", { freePlanMonthlyOrders: FREE_PLAN_MAX + 1 })).toBe(false);
    expect(isAllowedAuditEntry("unknown.action", {})).toBe(false);
  });
  it("sanitize drops personal data such as the support phone", () => {
    expect(sanitizeAuditDetails("settings.updated", { platformName: "X", supportWhatsapp: "201012345678", freePlanMonthlyOrders: 20, maintenanceMode: false }))
      .toEqual({ freePlanMonthlyOrders: 20, maintenanceMode: false });
    expect(sanitizeAuditDetails("nope", { a: 1 })).toBeNull();
  });
  it("demo store writes only allowlisted details", () => {
    demoStore.signIn("admin@orderly.app", "admin1234");
    demoStore.updateSettings({ platformName: "Orderly", freePlanMonthlyOrders: 20, supportWhatsapp: "201099998888", maintenanceMode: false });
    for (const entry of demoStore.auditLog()) {
      expect(isAllowedAuditEntry(entry.action, entry.details ?? {})).toBe(true);
      expect(JSON.stringify(entry.details)).not.toContain("2010999");
    }
  });
  it("SQL trigger lists exactly the same actions as the TypeScript allowlist", () => {
    // the newest migration that defines the trigger wins: the allowlist is amended over time (0066, 0069)
    const dir = "supabase/migrations";
    const sql = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .reverse()
      .map((f) => readFileSync(`${dir}/${f}`, "utf8"))
      .find((text) => /new\.action not in \(/.test(text))!;
    const m = sql.match(/new\.action not in \(([^)]*)\)/)!;
    const sqlActions = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
    expect(sqlActions).toEqual(Object.keys(AUDIT_ALLOWLIST).sort());
  });
});

describe("atomic order creation (source guards; the rollback proof is test:round3 on PostgreSQL)", () => {
  const src = readFileSync("src/app/actions/orders.ts", "utf8");
  it("createOrderAction is a single RPC with no compensating delete", () => {
    const body = src.slice(src.indexOf("export async function createOrderAction"), src.indexOf("export async function updateOrderAction"));
    expect(body).toContain('rpc("create_order"');
    expect(body).not.toMatch(/\.from\("orders"\)\s*\.insert|\.from\("order_items"\)\s*\.insert|\.delete\(\)/);
  });
  it("seller_id is never sent from the client", () => {
    const body = src.slice(src.indexOf("export async function createOrderAction"), src.indexOf("export async function updateOrderAction"));
    expect(body.replace(/\/\/.*$/gm, "")).not.toContain("seller_id");
  });
  it("migration defines create_order as SECURITY INVOKER and executable only by authenticated", () => {
    const sql = readFileSync("supabase/migrations/0005_round3_hardening.sql", "utf8");
    expect(sql).toMatch(/create_order\(p_order jsonb, p_items jsonb\) returns uuid\s+language plpgsql security invoker/);
    expect(sql).toContain("revoke all on function public.create_order(jsonb, jsonb) from public, anon;");
    expect(sql).toContain("grant execute on function public.create_order(jsonb, jsonb) to authenticated;");
  });
});

describe("production hygiene", () => {
  const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${d}/${e.name}`) : [`${d}/${e.name}`]));
  it("demo credentials are rendered only behind IS_DEMO", () => {
    for (const f of files("src/app").filter((x) => x.endsWith(".tsx"))) {
      const text = readFileSync(f, "utf8");
      if (/demo1234|admin1234/.test(text)) expect(text).toContain("IS_DEMO ?");
    }
  });
  it("the migrations contain no demo accounts or passwords", () => {
    for (const f of readdirSync("supabase/migrations")) {
      const sql = readFileSync(`supabase/migrations/${f}`, "utf8");
      expect(sql).not.toMatch(/demo1234|admin1234|demo@orderly|admin@orderly/);
    }
  });
  it(".env.example has an empty RATE_LIMIT_SALT (no known value)", () => {
    expect(readFileSync(".env.example", "utf8")).toMatch(/^RATE_LIMIT_SALT=$/m);
  });
});
