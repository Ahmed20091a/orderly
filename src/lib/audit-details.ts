/**
 * Audit log detail allowlist. The database trigger (migration 0005) enforces the
 * same table, and the demo store uses this copy. Per action: which keys may appear
 * and what shape each value must have. Anything else is dropped (demo) or rejected
 * (database), including free text that could carry personal data under a harmless key.
 */
import { FREE_PLAN_MAX, FREE_PLAN_MIN } from "./limits";

type Rule = (value: unknown) => boolean;
const isInt = (min: number, max: number): Rule => (v) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const isBool: Rule = (v) => typeof v === "boolean";
const isStr = (min: number, max: number): Rule => (v) => typeof v === "string" && v.length >= min && v.length <= max;
const oneOf = (...values: string[]): Rule => (v) => typeof v === "string" && values.includes(v);

export const AUDIT_ALLOWLIST: Record<string, { targetTypes: string[]; keys: Record<string, Rule> }> = {
  "admin.bootstrap": { targetTypes: ["admin"], keys: { method: oneOf("bootstrap_token") } },
  "admin.signed_in": { targetTypes: ["admin"], keys: { method: oneOf("email_code", "totp") } },
  "settings.updated": {
    targetTypes: ["platform_settings"],
    keys: { freePlanMonthlyOrders: isInt(FREE_PLAN_MIN, FREE_PLAN_MAX), maintenanceMode: isBool },
  },
  "seller.status_changed": { targetTypes: ["seller"], keys: { status: oneOf("active", "suspended") } },
  "audit.purged": { targetTypes: ["audit_log"], keys: { removed: isInt(0, Number.MAX_SAFE_INTEGER) } },
  "help_ticket.deleted": { targetTypes: ["help_tickets"], keys: { name: isStr(0, 80), messages: isInt(0, 9999999999), final: isStr(1, 200) } },
  "help.staff_reply": { targetTypes: ["help_ticket"], keys: { label: isStr(2, 60) } },
  "help.admin_reply": { targetTypes: ["help_ticket"], keys: { author: oneOf("admin", "assistant") } },
  "help.admin_note": { targetTypes: ["help_ticket"], keys: { length: isInt(1, 2000) } },
  "payment.exception_reviewed": { targetTypes: ["order_payment"], keys: { state: oneOf("refund_requested", "refunded", "kept") } },
  "help.ticket_status": { targetTypes: ["help_ticket"], keys: { status: oneOf("waiting_support", "answered", "closed") } },
  "google.rotation_failed": { targetTypes: ["user"], keys: { reason: oneOf("rotation_failed", "cleanup_failed") } },
  // sign-in security events: the HMAC hash only, never the email or IP
  "auth.signin": { targetTypes: ["auth"], keys: { outcome: oneOf("failed", "limited"), identity_hash: (v) => typeof v === "string" && /^[0-9a-f]{64}$/.test(v) } },
  "order.replacement_created": {
    targetTypes: ["order"],
    keys: { reason: oneOf("wrong_order", "wrong_tracking", "damaged", "other"), original: isStr(8, 8) },
  },
  "seller_plan.activated": {
    targetTypes: ["sellers"],
    keys: { monthly_limit: isInt(1, 100000), expires_at: (v) => v === null || isStr(0, 40)(v) },
  },
  "seller_plan.revoked": { targetTypes: ["sellers"], keys: { revoked: (v) => v === true } },
  "order.paid_cancelled": {
    targetTypes: ["order"],
    keys: {
      from_status: oneOf("new", "confirmed", "preparing", "shipped", "delivered", "cancelled", "returned"),
      payment_status: oneOf("paid", "refunded"),
      note: isStr(1, 200),
    },
  },
  "order.payment_transition": {
    targetTypes: ["order"],
    keys: {
      from_payment: oneOf("unpaid", "partial", "paid", "refunded"),
      to_payment: oneOf("unpaid", "partial", "paid", "refunded"),
    },
  },
  "order.refund_state": { targetTypes: ["order"], keys: { state: oneOf("completed", "failed") } },
  "order.deleted": {
    targetTypes: ["order"],
    keys: {
      seller: isStr(36, 36),
      status: oneOf("new", "confirmed", "preparing", "shipped", "delivered", "cancelled", "returned"),
      total: (v) => typeof v === "number" && v >= 0,
    },
  },
  "order.edited": {
    targetTypes: ["order"],
    keys: {
      seller: isStr(36, 36),
      fields: (v) =>
        Array.isArray(v) && v.length >= 1 && v.length <= 4 && v.every((x) => ["customer_name", "customer_phone", "customer_address", "total"].includes(x as string)),
    },
  },
};

/** Returns only allowlisted keys with valid values, or null when the action is unknown or nothing valid is left. */
export function sanitizeAuditDetails(action: string, details: Record<string, unknown>): Record<string, unknown> | null {
  const spec = AUDIT_ALLOWLIST[action];
  if (!spec) return null;
  const clean: Record<string, unknown> = {};
  for (const [key, rule] of Object.entries(spec.keys)) {
    if (key in details && rule(details[key])) clean[key] = details[key];
  }
  // an entry with no valid details is not recorded (same rule as the SQL trigger)
  return Object.keys(clean).length === 0 ? null : clean;
}

/** Strict check used by tests: true only when every key and value is allowed. */
export function isAllowedAuditEntry(action: string, details: Record<string, unknown>): boolean {
  const spec = AUDIT_ALLOWLIST[action];
  if (!spec) return false;
  const entries = Object.entries(details);
  // {} is rejected explicitly: every() on an empty list returns true
  if (entries.length === 0) return false;
  return entries.every(([k, v]) => spec.keys[k] !== undefined && spec.keys[k](v));
}
