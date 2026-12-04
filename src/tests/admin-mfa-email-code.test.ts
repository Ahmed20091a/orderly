import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { adminEmailCodeAllowed, adminMfaHoldsShell, adminMfaMethodFor, resolveAdminMfa } from "@/lib/admin-mfa";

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
    expect(page, "the page must resolve through the helper that treats a rejection as a failure").toContain("resolveAdminMfa");
    const lib = read("src/lib/admin-mfa.ts");
    expect(lib, "a rejected request must be detected").toContain("Promise.allSettled");
    expect(lib).toContain('factorResult.status === "rejected" || policyResult.status === "rejected"');
    // and that failure state renders an error card, not a form
    expect(page).toContain('if (method === "unknown")');
    expect(page).toContain("تعذر التحقق من إعدادات الأمان");
  });

  it("a retry calls both requests again", async () => {
    let factorCalls = 0;
    let policyCalls = 0;
    const calls = {
      factor: async () => {
        factorCalls += 1;
        return true;
      },
      policy: async () => {
        policyCalls += 1;
        return { enforced: true, enrolled: true };
      },
    };
    const first = await resolveAdminMfa(calls);
    expect(first.form).toBe("app");
    expect([factorCalls, policyCalls]).toEqual([1, 1]);
    // The retry button bumps a counter the effect depends on, so the same call runs again.
    const second = await resolveAdminMfa(calls);
    expect(second.form).toBe("app");
    expect([factorCalls, policyCalls], "a retry must re-run both requests, not just refresh the page").toEqual([2, 2]);

    // A failure is reported as a failure, and the next attempt still goes back out.
    const failing = {
      factor: async () => {
        factorCalls += 1;
        throw new Error("network");
      },
      policy: calls.policy,
    };
    const failed = await resolveAdminMfa(failing);
    expect(failed).toEqual({ form: "unknown", policy: null, failed: true });
    expect(factorCalls).toBe(3);
    expect(policyCalls).toBe(3);

    // And the page wires it: the counter is a dependency, and the button resets the state.
    const page = read(PAGE);
    expect(page).toContain("const [retry, setRetry] = useState(0)");
    expect(page, "the effect must depend on the retry counter").toMatch(/\}, \[retry\]\);/);
    expect(page).toContain("setRetry((n) => n + 1)");
    expect(page).toContain("setReady(false)");
    expect(page).toContain("setMethod(null)");
  });

  it("the page cannot draw the email form before the policy resolves", () => {
    const page = read(PAGE);
    // method starts unknown, so neither branch can render on the first paint
    expect(page).toContain("useState<AdminMfaForm | null>(null)");
    // the blank shell covers the unresolved-method state through the helper, which keeps the
    // enroll screen (no method to resolve) out of that shell
    expect(page, "the shell must still cover an unresolved method").toContain("adminMfaHoldsShell({ ready, mode, method })");
    expect(adminMfaHoldsShell({ ready: true, mode: "verify", method: null })).toBe(true);
    // and the emailed form is reachable only through the resolved method
    expect(page).toContain('method === "email"');
  });
});

describe("the enroll screen is not held blank by a missing policy decision", () => {
  it("adminMfaHoldsShell lets enroll draw as soon as it is ready", () => {
    expect(adminMfaHoldsShell({ ready: false, mode: "enroll", method: null })).toBe(true);
    expect(adminMfaHoldsShell({ ready: true, mode: "enroll", method: null })).toBe(false);
    expect(adminMfaHoldsShell({ ready: true, mode: "verify", method: null })).toBe(true);
    expect(adminMfaHoldsShell({ ready: true, mode: "verify", method: "app" })).toBe(false);
    expect(adminMfaHoldsShell({ ready: true, mode: "verify", method: "email" })).toBe(false);
    // The error card is a screen the page must draw, not a shell to hold.
    expect(adminMfaHoldsShell({ ready: true, mode: "verify", method: "unknown" })).toBe(false);
  });

  it("the page asks the helper instead of blanking on a null method", () => {
    const page = read(PAGE);
    expect(page, "the guard must go through adminMfaHoldsShell").toContain("adminMfaHoldsShell({ ready, mode, method })");
    expect(page, "a bare null-method guard blanks the enroll screen").not.toMatch(/!ready \|\| method === null/);
  });
});
