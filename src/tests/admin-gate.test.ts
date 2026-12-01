import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
const read = (f: string) => readFileSync(f, "utf8");

/** Splits a source file into its exported server-action bodies. */
function exportedActions(file: string): { name: string; body: string }[] {
  const text = read(file);
  const marks = [...text.matchAll(/export async function ([A-Za-z0-9_]+)/g)];
  return marks.map((m, i) => ({ name: m[1], body: text.slice(m.index, i + 1 < marks.length ? marks[i + 1].index : text.length) }));
}

// Every admin mutation entry point and the gate it must pass. Two layers exist on purpose:
// the app-layer requireAdmin() in the action files, and the database-layer assert_admin_aal2()
// inside every admin RPC, which also covers admin-payments.ts (its RPCs are all gated).
const APP_GATED_FILES = ["src/app/actions/admin.ts", "src/app/actions/admin-help.ts", "src/app/actions/admin-replacements.ts", "src/app/actions/feedback.ts"];
const DB_GATED_RPCS = ["admin_payment_exceptions", "admin_review_payment_exception"];

describe("admin MFA choke point (every admin mutation is gated)", () => {
  it("every exported admin action calls requireAdmin() before doing anything", () => {
    for (const file of APP_GATED_FILES) {
      for (const action of exportedActions(file)) {
        if (!action.name.startsWith("admin")) continue;
        expect(action.body, `${file}:${action.name} must call requireAdmin()`).toContain("requireAdmin()");
      }
    }
  });

  it("admin-payments.ts calls only database functions that assert aal2 themselves", () => {
    const file = "src/app/actions/admin-payments.ts";
    for (const action of exportedActions(file)) {
      if (!action.name.startsWith("admin")) continue;
      const calls = [...action.body.matchAll(/\.rpc\(\s*"([a-z0-9_]+)"/g)].map((m) => m[1]);
      expect(calls.length, `${file}:${action.name} must call a gated RPC`).toBeGreaterThan(0);
      for (const rpc of calls) expect(DB_GATED_RPCS, `${file}:${action.name} calls ungated RPC ${rpc}`).toContain(rpc);
    }
  });

  it("the latest definition of each admin RPC asserts aal2 in the database", () => {
    const migrations = walk("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
    for (const rpc of DB_GATED_RPCS) {
      // last migration that (re)defines this function wins
      const defs = migrations.filter((f) => read(f).includes(`create or replace function public.${rpc}(`));
      expect(defs.length, `no migration defines ${rpc}`).toBeGreaterThan(0);
      expect(read(defs[defs.length - 1]), `${rpc} must call assert_admin_aal2()`).toContain("assert_admin_aal2()");
    }
  });

  it("there is no API route under /admin (admin mutations exist only as gated server actions)", () => {
    const adminRoutes = walk("src/app/admin").filter((f) => f.endsWith("route.ts"));
    expect(adminRoutes).toEqual([]);
  });

  it("the admin panel layout redirects non-aal2 sessions to the in-app MFA page", () => {
    const layout = read("src/app/admin/(panel)/layout.tsx");
    expect(layout).toContain("/admin/mfa?mode=enroll");
    expect(layout).toContain("/admin/mfa?mode=verify");
  });
});
