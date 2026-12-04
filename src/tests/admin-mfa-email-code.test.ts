import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { adminEmailCodeAllowed, adminMfaMethodFor } from "@/lib/admin-mfa";

const AUTH = "src/app/actions/auth.ts";
const PAGE = "src/app/admin/mfa/page.tsx";
const read = (file: string) => readFileSync(file, "utf8");

interface GuardScan {
  /** offset of the `if (totpEnforced && totpEnrolled) return ...` guard, -1 when absent */
  guardAt: number;
  /** offset of the first call to the named function inside the action, -1 when absent */
  callAt: number;
}

/** Parses the file and looks inside one exported function: is there a return-guard on
 *  enforced+enrolled TOTP, and does it sit before the call that does the damage? */
function scanAction(file: string, action: string, callName: string): GuardScan {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  let guardAt = -1;
  let callAt = -1;
  for (const stmt of source.statements) {
    if (!ts.isFunctionDeclaration(stmt) || stmt.name?.text !== action || !stmt.body) continue;
    const visit = (node: ts.Node) => {
      if (ts.isIfStatement(node)) {
        const condition = node.expression.getText(source);
        const body = node.thenStatement.getText(source);
        if (condition.includes("totpEnforced") && condition.includes("totpEnrolled") && body.includes("return")) {
          guardAt = node.getStart(source);
        }
      }
      if (ts.isCallExpression(node) && callAt === -1) {
        const target = node.expression;
        const name = ts.isIdentifier(target)
          ? target.text
          : ts.isPropertyAccessExpression(target)
            ? target.name.text
            : "";
        const arg0 = node.arguments[0];
        const rpcName = arg0 && ts.isStringLiteral(arg0) ? arg0.text : "";
        if (name === callName || rpcName === callName) callAt = node.getStart(source);
      }
      ts.forEachChild(node, visit);
    };
    visit(stmt.body);
  }
  return { guardAt, callAt };
}

describe("the emailed admin code is closed when TOTP is enforced and enrolled", () => {
  it("adminEmailCodeAllowed refuses the emailed path only in the enforced+enrolled state", () => {
    expect(adminEmailCodeAllowed({ enforced: true, enrolled: true })).toBe(false);
    expect(adminEmailCodeAllowed({ enforced: true, enrolled: false })).toBe(true);
    expect(adminEmailCodeAllowed({ enforced: false, enrolled: true })).toBe(true);
    expect(adminEmailCodeAllowed({ enforced: false, enrolled: false })).toBe(true);
    // An unknown policy is treated as closed: nothing is offered on a guess.
    expect(adminEmailCodeAllowed(null)).toBe(false);
  });

  it("the page opens on the app field whenever the emailed code is closed", () => {
    const locked = { enforced: true, enrolled: true };
    expect(adminMfaMethodFor({ hasFactor: false, policy: locked })).toBe("app");
    expect(adminMfaMethodFor({ hasFactor: true, policy: locked })).toBe("app");
    expect(adminMfaMethodFor({ hasFactor: true, policy: { enforced: false, enrolled: true } })).toBe("app");
    expect(adminMfaMethodFor({ hasFactor: false, policy: { enforced: false, enrolled: true } })).toBe("email");
    // An unknown policy never opens the emailed form: with a factor the app field is safe,
    // without one the page must show its error state instead of guessing.
    expect(adminMfaMethodFor({ hasFactor: false, policy: null })).toBe("unknown");
    expect(adminMfaMethodFor({ hasFactor: true, policy: null })).toBe("app");
  });

  it("sending an admin code is refused in that state, before any mail is built", () => {
    const scan = scanAction(AUTH, "sendAdminCodeAction", "sendMail");
    expect(scan.guardAt, "sendAdminCodeAction has no enforced+enrolled guard that returns").toBeGreaterThanOrEqual(0);
    expect(scan.callAt, "sendAdminCodeAction never calls sendMail — did the action move?").toBeGreaterThanOrEqual(0);
    expect(scan.guardAt, "the guard must run before sendMail, or a mail still goes out").toBeLessThan(scan.callAt);
  });

  it("verifying an admin code is refused in the same state", () => {
    const scan = scanAction(AUTH, "verifyAdminCodeAction", "admin_verify_email_code");
    expect(scan.guardAt, "verifyAdminCodeAction has no enforced+enrolled guard that returns").toBeGreaterThanOrEqual(0);
    expect(scan.callAt).toBeGreaterThanOrEqual(0);
    expect(scan.guardAt).toBeLessThan(scan.callAt);
  });

  it("a failed policy request never falls back to the email form", () => {
    // The shape the page uses: a rejected request is not "no factor, no policy".
    const methods = [
      adminMfaMethodFor({ hasFactor: false, policy: null }),
      adminMfaMethodFor({ hasFactor: false, policy: null }),
    ];
    for (const m of methods) expect(m).not.toBe("email");
    expect(methods.every((m) => m === "unknown")).toBe(true);

    const page = read(PAGE);
    // allSettled, so a rejection is seen as a failure rather than as a false answer.
    expect(page, "a rejected policy call must be detected").toContain("Promise.allSettled");
    expect(page).toContain('factorResult.status === "rejected" || policyResult.status === "rejected"');
    // and that failure state renders an error card, not a form
    expect(page).toContain('if (method === "unknown")');
    expect(page).toContain("تعذر التحقق من إعدادات الأمان");
  });

  it("the page cannot draw the email form before the policy resolves", () => {
    const page = read(PAGE);
    // method starts unknown, so neither branch can render on the first paint
    expect(page).toContain("useState<AdminMfaForm | null>(null)");
    expect(page, "the blank shell must also cover the unresolved-method state").toMatch(/if \(!ready \|\| method === null\)/);
    // and the emailed form is reachable only through the resolved method
    expect(page).toContain('method === "email"');
  });
});
