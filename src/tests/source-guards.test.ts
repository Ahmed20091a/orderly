import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
const appFiles = walk("src").filter((f) => /\.tsx?$/.test(f) && !f.includes("/tests/"));
const read = (f: string) => readFileSync(f, "utf8");

describe("service role review (every use is enumerated)", () => {
  it("the service role key is read in exactly one file", () => {
    const users = appFiles.filter((f) => read(f).includes("SUPABASE_SERVICE_ROLE_KEY"));
    // env.ts and mode.ts only check that the variable is present (mode.ts to keep it out of demo
    // builds); they never read the value. Only supabase/server.ts uses it.
    expect(users).toEqual(["src/lib/env.ts", "src/lib/mode.ts", "src/lib/supabase/server.ts"]);
  });

  it("the old general-purpose admin client no longer exists", () => {
    for (const file of appFiles) expect(read(file)).not.toMatch(/supabaseAdmin/);
  });

  it("the service role can only call the listed RPCs", () => {
    const text = read("src/lib/supabase/server.ts");
    expect(text).toContain('["consume_rate_limit", "get_public_order", "claim_first_admin", "get_public_store", "submit_store_order", "get_quote_data", "capture_lead", "prepare_gateway_checkout", "get_gateway_for_webhook", "record_gateway_payment", "record_gateway_intention", "daily_digest", "list_open_stores", "unconfirmed_user_by_email", "issue_signup_code", "check_signup_code", "prepare_signup_email", "list_open_products", "anonymize_customer", "account_exists_by_email", "confirmed_user_by_email", "issue_reset_code", "check_reset_code", "revoke_user_sessions", "google_account_state", "complete_google_profile", "purge_platform_requests", "get_platform_connection", "ingest_platform_order", "save_platform_connection", "purge_platform_events", "save_platform_pull", "get_platform_pull", "finish_platform_pull", "advance_platform_pull_cursor", "list_due_platform_pulls", "set_google_rotation", "google_rotation_pending", "list_pending_google_rotations", "help_open_ticket", "help_ticket_thread", "help_add_message", "help_close_ticket", "submit_feedback_v2", "rate_feedback", "store_reviews", "google_new_nonce", "google_use_nonce", "claim_google_rotation", "finish_google_rotation", "list_push_subscriptions", "drop_push_subscription", "audit_google_rotation_failed", "record_payment_exception_attempt", "list_pending_payment_exceptions", "claim_failed_payment_exceptions", "mark_payment_exception_alert", "admin_totp_enrolled", "help_visitor_delete", "help_sweep", "record_csp_report", "audit_auth_signin", "gateway_sealed_for", "set_gateway_enabled_verified"]');
    const callers = appFiles.filter((f) => /serviceRpc\(/.test(read(f)) && f !== "src/lib/supabase/server.ts");
    const names = callers.flatMap((f) => [...read(f).matchAll(/serviceRpc\(\s*"([a-z0-9_]+)"/g)].map((m) => `${f}:${m[1]}`));
    expect(names.sort()).toEqual([
      "src/app/actions/admin.ts:claim_first_admin",
      "src/app/actions/auth.ts:audit_auth_signin",
      "src/app/actions/auth.ts:unconfirmed_user_by_email",
      "src/app/actions/feedback.ts:rate_feedback",
      "src/app/actions/feedback.ts:store_reviews",
      "src/app/actions/feedback.ts:submit_feedback_v2",
      "src/app/actions/gateways.ts:gateway_sealed_for",
      "src/app/actions/gateways.ts:set_gateway_enabled_verified",
      "src/app/actions/google.ts:complete_google_profile",
      "src/app/actions/google.ts:google_new_nonce",
      "src/app/actions/orders.ts:get_public_order",
      "src/app/actions/platform-pull.ts:save_platform_pull",
      "src/app/actions/platforms.ts:save_platform_connection",
      "src/app/actions/store.ts:anonymize_customer",
      "src/app/actions/store.ts:capture_lead",
      "src/app/actions/store.ts:get_public_store",
      "src/app/actions/store.ts:get_quote_data",
      "src/app/actions/store.ts:get_quote_data",
      "src/app/actions/store.ts:list_open_products",
      "src/app/actions/store.ts:list_open_stores",
      "src/app/actions/store.ts:submit_store_order",
      "src/app/api/cron/daily/route.ts:admin_totp_enrolled",
      "src/app/api/cron/daily/route.ts:claim_google_rotation",
      "src/app/api/cron/daily/route.ts:daily_digest",
      "src/app/api/cron/daily/route.ts:finish_google_rotation",
      "src/app/api/cron/daily/route.ts:help_sweep",
      "src/app/api/cron/daily/route.ts:list_due_platform_pulls",
      "src/app/api/cron/daily/route.ts:list_pending_google_rotations",
      "src/app/api/cron/daily/route.ts:purge_platform_events",
      "src/app/api/cron/daily/route.ts:purge_platform_requests",
      "src/app/api/cron/daily/route.ts:revoke_user_sessions",
      "src/app/api/csp-report/route.ts:record_csp_report",
      "src/app/api/help/[id]/route.ts:help_add_message",
      "src/app/api/help/[id]/route.ts:help_close_ticket",
      "src/app/api/help/[id]/route.ts:help_ticket_thread",
      "src/app/api/help/[id]/route.ts:help_ticket_thread",
      "src/app/api/help/[id]/route.ts:help_visitor_delete",
      "src/app/api/help/route.ts:help_open_ticket",
      "src/app/api/pay/start/route.ts:prepare_gateway_checkout",
      "src/app/api/pay/start/route.ts:record_gateway_intention",
      "src/app/api/webhooks/orders/[platform]/[token]/route.ts:get_platform_connection",
      "src/app/api/webhooks/orders/[platform]/[token]/route.ts:ingest_platform_order",
      "src/app/api/webhooks/paymob/[seller]/route.ts:get_gateway_for_webhook",
      "src/app/api/webhooks/paymob/[seller]/route.ts:record_gateway_payment",
      "src/app/api/webhooks/paymob/[seller]/route.ts:record_payment_exception_attempt",
      "src/app/auth/callback/route.ts:audit_google_rotation_failed",
      "src/app/auth/callback/route.ts:audit_google_rotation_failed",
      "src/app/auth/callback/route.ts:claim_google_rotation",
      "src/app/auth/callback/route.ts:finish_google_rotation",
      "src/app/auth/callback/route.ts:google_account_state",
      "src/app/auth/callback/route.ts:google_rotation_pending",
      "src/app/auth/callback/route.ts:google_use_nonce",
      "src/app/auth/callback/route.ts:revoke_user_sessions",
      "src/app/auth/callback/route.ts:set_google_rotation",
      "src/app/s/[slug]/page.tsx:get_public_store",
      "src/app/s/[slug]/page.tsx:store_reviews",
      "src/app/sitemap.ts:list_open_stores",
      "src/lib/marketplace-data.ts:list_open_products",
      "src/lib/marketplace-data.ts:list_open_stores",
      "src/lib/payment-exceptions.ts:claim_failed_payment_exceptions",
      "src/lib/payment-exceptions.ts:list_pending_payment_exceptions",
      "src/lib/payment-exceptions.ts:mark_payment_exception_alert",
      "src/lib/payment-exceptions.ts:record_payment_exception_attempt",
      "src/lib/platforms/pull-sync.ts:finish_platform_pull",
      "src/lib/platforms/pull-sync.ts:finish_platform_pull",
      "src/lib/platforms/pull-sync.ts:finish_platform_pull",
      "src/lib/platforms/pull-sync.ts:get_platform_pull",
      "src/lib/platforms/pull-sync.ts:ingest_platform_order",
      "src/lib/push.ts:drop_push_subscription",
      "src/lib/push.ts:list_push_subscriptions",
      "src/lib/reset-code.ts:check_reset_code",
      "src/lib/reset-code.ts:confirmed_user_by_email",
      "src/lib/reset-code.ts:confirmed_user_by_email",
      "src/lib/reset-code.ts:issue_reset_code",
      "src/lib/reset-code.ts:revoke_user_sessions",
      "src/lib/signup-code.ts:check_signup_code",
      "src/lib/signup-code.ts:issue_signup_code",
      "src/lib/signup-code.ts:prepare_signup_email",
      "src/lib/signup-code.ts:unconfirmed_user_by_email",
    ]);
  });

  it("admin actions never import the service role helper for reads", () => {
    expect(read("src/app/actions/admin.ts")).not.toMatch(/\.from\("(admins|audit_log|sellers|orders)"\)/);
  });
});

describe("every server action is covered by a check", () => {
  const actionFiles = ["admin", "auth", "orders", "seller", "store", "gateways", "google", "sources"].map((n) => `src/app/actions/${n}.ts`);
  it("each exported action authenticates, validates, or is a public entry point on the allowlist", () => {
    const publicEntryPoints = new Set(["signUpAction", "signInAction", "requestPasswordResetAction", "startGoogleAction", "verifyResetCodeAction", "setNewPasswordAction", "getPublicOrderAction", "claimAdminAction", "getPlatformSettingsAction", "signOutAction", "getSessionAction", "isAdminAction", "getPublicStoreAction", "submitStoreOrderAction", "signUpCustomerAction", "quoteStoreOrderAction", "captureLeadAction", "listOpenStoresAction", "listOpenProductsAction", "verifySignupCodeAction", "resendSignupCodeAction"]);
    for (const file of actionFiles) {
      const text = read(file);
      const parts = text.split(/export async function /).slice(1);
      for (const part of parts) {
        const name = part.slice(0, part.indexOf("("));
        const body = part.slice(0, part.search(/\nexport async function |$/));
        const guarded = /requireAdmin\(\)|auth\.getUser\(\)|await owner\(\)|safeParse|publicIdSchema/.test(body);
        expect(guarded || publicEntryPoints.has(name), `${file}:${name}`).toBe(true);
        if (file.endsWith("admin.ts") && !name.startsWith("claim")) expect(body, `${name} must call requireAdmin`).toContain("requireAdmin()");
      }
    }
  });
});

describe("use server files", () => {
  it("export only async functions (a const or class export breaks every action at runtime)", () => {
    for (const file of appFiles.filter((f) => /^\s*["']use server["']/.test(read(f)))) {
      const bad = read(file).split("\n").filter((l) => /^export (const|let|var|class|default|function\b)/.test(l));
      expect(bad, file).toEqual([]);
    }
  });
});

describe("tracking token hygiene", () => {
  it("nothing logs tokens or errors from tracking actions", () => {
    const allowed = (f: string) => f.endsWith("api/client-error/route.ts") || f === "src/lib/server-log.ts";
    for (const file of appFiles.filter((f) => !allowed(f))) expect(read(file), file).not.toMatch(/console\.(log|error|warn|info|debug)/);
    // the server log helper stays sanitized: fixed scope + truncated error message only
    const slog = read("src/lib/server-log.ts");
    expect(slog.match(/console\./g)?.length).toBe(1);
    expect(slog).toContain("console.error(`${scope}: ${msg.slice(0, 200)}`)");
  });

  it("the client error route logs only the sanitized report", () => {
    const route = read("src/app/api/client-error/route.ts");
    expect(route.match(/console\./g)?.length).toBe(1);
    expect(route).toContain('console.error("client-error", JSON.stringify(report))');
    expect(route).toContain("sanitizeClientError");
  });

  it("token generation uses a CSPRNG, never Math.random", () => {
    const utils = read("src/lib/utils.ts");
    expect(utils).toContain("crypto.getRandomValues");
    for (const file of appFiles.filter((f) => !f.endsWith("toast.tsx"))) expect(read(file), file).not.toMatch(/Math\.random/);
  });

  it("error messages returned to the client never include the token or database text", () => {
    const orders = read("src/app/actions/orders.ts");
    const fn = orders.slice(orders.indexOf("export async function getPublicOrderAction"), orders.indexOf("export async function updateOrderDetailsAction"));
    expect(fn).not.toMatch(/error\.message|\$\{publicId\}|\+ publicId/);
  });

  it("the SQL token default and trigger both use 24 random bytes (192 bits)", () => {
    const sql = ["0001_init.sql", "0003_security_hardening.sql", "0004_round2_hardening.sql"].map((f) => read(`supabase/migrations/${f}`)).join("\n");
    const uses = sql.match(/gen_random_bytes\((\d+)\)/g) ?? [];
    expect(uses.length).toBeGreaterThan(0);
    for (const use of uses) expect(use).toBe("gen_random_bytes(24)");
  });
});

describe("documentation matches the code", () => {
  const docs = ["README.md", "SECURITY.md", "FEATURES.md", "supabase/README.md"].map((f) => [f, read(f)] as const);
  it("no document claims a 128-bit token, a tamper-proof audit log or a PGlite-only proof", () => {
    for (const [file, text] of docs) {
      expect(text, file).not.toMatch(/128[ -]?(bit|بت)/i);
      expect(text, file).not.toMatch(/غير قابل للتلاعب مطلقًا|tamper[- ]proof(?! against)/i);
    }
  });
  it("every document names the same migrations", () => {
    for (const [file, text] of docs) if (/0003/.test(text)) expect(text, file).toContain("0004");
  });
});

describe("store_configs writes (column grants forbid writing seller_id)", () => {
  it("no upsert into store_configs anywhere in app code", () => {
    for (const file of appFiles) {
      expect(read(file)).not.toMatch(/\.from\("store_configs"\)\.upsert/);
    }
  });

  it("gateway toggles propagate the pay-option sync result instead of dropping it", () => {
    const text = read("src/app/actions/gateways.ts");
    // a dropped result is what hid the silent upsert failure from sellers; both callers must return it
    expect(text).not.toMatch(/await syncPayOption\(/);
    expect(text.match(/return syncPayOption\(/g)?.length).toBe(2);
  });
});

describe("web-push import", () => {
  it("uses the namespace import: web-push v4 has no default export, so a default import left push notifications silently never sent", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/lib/push.ts", "utf8").split("\n")[0]).toBe('import * as webpush from "web-push";');
  });
});
