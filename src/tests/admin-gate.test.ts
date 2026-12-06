import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
const read = (f: string) => readFileSync(f, "utf8");

interface ParsedAction {
  name: string;
  /** every function/method name invoked anywhere in the action body (AST walk) */
  calls: string[];
  /** string literals passed as the first argument of any .rpc("<name>") call */
  rpcNames: string[];
}

/** Parses a source file with the TypeScript compiler and returns its exported async functions
 *  with the call expressions inside each — structure, not substrings: a commented-out or dead
 *  requireAdmin() does not count, and a renamed or indirect call is seen for what it is. */
function exportedActions(file: string): ParsedAction[] {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  const out: ParsedAction[] = [];
  for (const stmt of source.statements) {
    if (!ts.isFunctionDeclaration(stmt) || !stmt.name || !stmt.body) continue;
    const isExported = stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!isExported) continue;
    const calls: string[] = [];
    const rpcNames: string[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const expr = node.expression;
        if (ts.isIdentifier(expr)) calls.push(expr.text);
        else if (ts.isPropertyAccessExpression(expr)) {
          calls.push(expr.name.text);
          if (expr.name.text === "rpc") {
            const first = node.arguments[0];
            if (first && ts.isStringLiteral(first)) rpcNames.push(first.text);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(stmt.body);
    out.push({ name: stmt.name.text, calls, rpcNames });
  }
  return out;
}

// Every admin mutation entry point and the gate it must pass. Two layers exist on purpose:
// the app-layer requireAdmin() in the action files, and the database-layer assert_admin_aal2()
// inside every admin RPC, which also covers admin-payments.ts (its RPCs are all gated).
const APP_GATED_FILES = ["src/app/actions/admin.ts", "src/app/actions/admin-help.ts", "src/app/actions/admin-replacements.ts", "src/app/actions/feedback.ts"];
const DB_GATED_RPCS = ["admin_payment_exceptions", "admin_review_payment_exception"];

describe("admin MFA choke point (every admin mutation is gated)", () => {
  it("every exported admin action calls requireAdmin() (AST-verified call expression)", () => {
    for (const file of APP_GATED_FILES) {
      for (const action of exportedActions(file)) {
        if (!action.name.startsWith("admin")) continue;
        expect(action.calls, `${file}:${action.name} must call requireAdmin()`).toContain("requireAdmin");
      }
    }
  });

  it("admin-payments.ts calls only database functions that assert aal2 themselves", () => {
    const file = "src/app/actions/admin-payments.ts";
    for (const action of exportedActions(file)) {
      if (!action.name.startsWith("admin")) continue;
      expect(action.rpcNames.length, `${file}:${action.name} must call a gated RPC`).toBeGreaterThan(0);
      for (const rpc of action.rpcNames) expect(DB_GATED_RPCS, `${file}:${action.name} calls ungated RPC ${rpc}`).toContain(rpc);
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

// /problems-new (the new problems board) is served by a route handler, not a page, so it must
// carry the admin panel's own gate itself. These assertions are structural: the gate calls, the
// redirect targets, and the order that puts the gate before the document is built.
describe("/problems-new is admin-only", () => {
  const route = read("src/app/problems-new/route.ts");

  it("uses the same gate as the admin panel", () => {
    expect(route).toContain("isAdminAction()");
    expect(route).toContain("getSessionAction()");
  });

  it("sends a non-admin to the admin login and an aal1 admin to the MFA page", () => {
    expect(route).toContain('"/admin/login"');
    expect(route).toContain("/admin/mfa?mode=enroll");
    expect(route).toContain("/admin/mfa?mode=verify");
  });

  it("checks access before it builds the response", () => {
    expect(route.indexOf("isAdminAction()")).toBeLessThan(route.indexOf("new NextResponse("));
  });

  it("keeps the board out of public/ (nothing world-readable by path)", () => {
    const publicFiles = walk("public").map((f) => f.toLowerCase());
    expect(publicFiles.filter((f) => f.includes("problem") || f.includes("board"))).toEqual([]);
    // it lives in content/ and the route reads it from there
    expect(read("content/problems-board.html")).toContain("لوحة مشاكل Orderly");
    expect(route).toContain('join(process.cwd(), "content", "problems-board.html")');
  });

  it("ships the board file with the function on Vercel", () => {
    expect(read("next.config.ts")).toContain('outputFileTracingIncludes: { "/problems-new": ["./content/problems-board.html"] }');
  });

  it("is disallowed in robots.txt and marked noindex by the middleware", () => {
    expect(read("src/app/robots.ts")).toContain('"/problems-new"');
    expect(read("src/middleware.ts")).toContain("|problems-new");
  });
});
