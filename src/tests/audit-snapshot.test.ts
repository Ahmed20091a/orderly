import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { AUDIT_ALLOWLIST } from "@/lib/audit-details";

// Fixed reference: removing an action from the allowlist (as migration 0063 did) fails here by name.
// Adding one is deliberate: add it to this list in the same change.
const REFERENCE = [
  "admin.bootstrap", "admin.signed_in", "audit.purged", "auth.signin", "google.rotation_failed", "help.admin_note", "help.admin_reply", "help.staff_reply",
  "help.ticket_status", "help_ticket.deleted", "order.deleted", "order.edited", "order.paid_cancelled", "order.payment_transition", "order.refund_state", "order.replacement_created", "payment.exception_reviewed", "seller.status_changed", "seller_plan.activated", "seller_plan.revoked", "settings.updated",
];

describe("audit allowlist snapshot", () => {
  it("TypeScript allowlist equals the reference", () => {
    expect(Object.keys(AUDIT_ALLOWLIST).sort()).toEqual(REFERENCE);
  });
  it("the newest sanitizer migration keeps every reference action", () => {
    const dir = "supabase/migrations";
    const sql = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().reverse().map((f) => readFileSync(`${dir}/${f}`, "utf8")).find((t) => /new\.action not in \(/.test(t))!;
    const listed = [...sql.match(/new\.action not in \(([^)]*)\)/)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
    for (const a of REFERENCE) expect(listed, `missing ${a}`).toContain(a);
  });
});
