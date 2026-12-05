/** Privileged-function inventory: enumerate EVERY SECURITY DEFINER function in the public
 *  schema straight from pg_proc and classify each one by its actual reachable privileges,
 *  not by its name:
 *    aal2-gated    body calls assert_admin_aal2()
 *    trigger       returns trigger: fired by tables, never callable as an RPC
 *    service-only  EXECUTE granted to no low-privilege role (public/anon/authenticated)
 *    public-facing callable by anon/authenticated BY DESIGN; each one must appear in the
 *                  justified allowlist below or CI fails
 *  A newly introduced SECURITY DEFINER function that low-privilege roles can call and that
 *  is neither aal2-gated nor explicitly justified here fails CI.
 *  Runs on real PostgreSQL through the embedded harness. */
import { startServer, stopServer, freshDb, createSuite } from "./lib/pg-harness.mjs";

const suite = createSuite("admin-gate-reverse");
await startServer();
const db = await freshDb();

// Admin-named functions allowed not to call assert_admin_aal2() themselves, each with its
// compensating guard that must be present in the function body instead.
const EXEMPTIONS = [
  ["assert_admin_aal2", null, "the aal2 assertion itself"],
  ["is_admin", null, "boolean predicate used by the other gates; performs no writes"],
  ["claim_first_admin", null, "bootstrap: creates the very first admin, cannot require an existing aal2 admin"],
  ["admin_access", "is_admin", "read-only status for the MFA page; answers only whether the caller is an admin"],
  ["admin_totp_required", "auth.uid()", "read-only MFA-page helper scoped to the caller's own session"],
  ["admin_email_verified", "admin_session_id", "read-only check bound to the caller's own login session"],
  ["admin_issue_email_code", "not_authenticated", "the email-MFA path itself (must run at aal1); guards with not_authenticated + forbidden"],
  ["admin_verify_email_code", "forbidden", "the email-MFA path itself (must run at aal1); guards with not_authenticated + forbidden"],
  ["admin_totp_enrolled", null, "service-role-only digest/banner helper; runs from the daily cron with no caller session, returns only whether any verified TOTP factor exists"],
];

// SECURITY DEFINER functions intentionally callable by anon/authenticated. These are the
// app's own session RPCs: the browser calls them as the signed-in user, and each one scopes
// itself to the caller inside the function body. Entry shape: [name, guard, why] where guard
// is a token that MUST appear in the function body (its compensating control), or null for a
// read-only predicate over non-user data. A function callable by anon/authenticated that is
// not listed here, or whose guard token disappears, fails CI.
const JUSTIFIED_PUBLIC = [
  // admin MFA path at aal1 / pre-aal2 (authenticated admin before the second factor)
  ["assert_admin_aal2", null, "the aal2 assertion itself; calling it without aal2 only raises"],
  ["admin_access", "is_admin", "read-only status for the MFA page; answers only whether the caller is an admin"],
  ["admin_totp_required", "auth.uid()", "read-only MFA-page helper scoped to the caller's own session"],
  ["admin_email_verified", "admin_session_id", "read-only check bound to the caller's own login session"],
  ["admin_issue_email_code", "not_authenticated", "the email-MFA path itself (must run at aal1); guards with not_authenticated + forbidden"],
  ["admin_verify_email_code", "forbidden", "the email-MFA path itself (must run at aal1); guards with not_authenticated + forbidden"],
  // customer self-service (authenticated customer, own rows only)
  ["customer_orders", "auth.uid()", "returns only the caller's own orders (auth.uid() scoped)"],
  // merchant self-service (authenticated merchant, own rows only)
  ["set_store", "auth.uid()", "the merchant's own signup/store row"],
  ["set_gateway_enabled", "auth.uid()", "seller-side DISABLE only after 0134 (enable raises enable_requires_server_check); re-checks auth and active seller; flips only the caller own row"],
  ["review_order", "auth.uid()", "merchant reviews only their own store's orders"],
  ["save_source_step", "auth.uid()", "saves the caller's own onboarding step"],
  ["request_platform", "auth.uid()", "requests a platform connection for the caller's own store"],
  ["list_platform_connections", "auth.uid()", "lists only the caller's own platform connections"],
  ["list_platform_pull", "auth.uid()", "lists only the caller's own pull-sync state"],
  ["remove_platform_connection", "auth.uid()", "removes only the caller's own platform connection"],
  // read-only predicates over the caller's own row or global config (no other user's data)
  ["seller_is_active", "auth.uid()", "boolean on the caller's own seller row"],
  ["seller_is_suspended", "auth.uid()", "boolean on the caller's own seller row"],
  ["seller_mark_refund_state", "auth.uid()", "merchant moves only their own order's refund record (seller_id = auth.uid() check), one-way state machine"],
  ["free_plan_limit", null, "read-only plan-config number, no user data"],
  ["my_plan", "auth.uid()", "read-only: the caller's own plan/usage row (auth.uid() scoped)"],
  ["session_bundle", "auth.uid()", "read-only: the caller's own seller, customer and plan rows plus a product count, every read scoped to auth.uid()"],
];

const all = await db.owner.query(`
  select p.proname, p.prosrc, p.proacl, p.prorettype::regtype::text as rettype
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
   order by 1`);

// Who may call this function? proacl = NULL means default PUBLIC execute (everyone).
// node-pg returns aclitem[] as a raw string ("{g=X/o,g2=X/o}"); accept both shapes.
function aclItems(acl) {
  if (acl === null) return null;
  if (Array.isArray(acl)) return acl;
  return String(acl).replace(/^\{|\}$/g, "").split(",").filter(Boolean);
}
function callableByLowRoles(acl) {
  if (acl === null) return true;
  for (const item of aclItems(acl)) {
    // aclitem text: grantee=privs/grantor; empty grantee means PUBLIC
    const grantee = item.slice(0, item.indexOf("="));
    const privs = item.slice(item.indexOf("=") + 1, item.indexOf("/"));
    if ((grantee === "" || grantee === "anon" || grantee === "authenticated") && privs.includes("X")) return true;
  }
  return false;
}

const buckets = { gated: [], trigger: [], service: [], publicFacing: [] };
for (const r of all.rows) {
  if (r.prosrc.includes("assert_admin_aal2")) buckets.gated.push(r.proname);
  else if (r.rettype === "trigger") buckets.trigger.push(r.proname);
  else if (!callableByLowRoles(r.proacl)) buckets.service.push(r.proname);
  else buckets.publicFacing.push(r.proname);
}

suite.check(`inventory covers every SECURITY DEFINER function (${all.rows.length} total: ${buckets.gated.length} aal2-gated, ${buckets.trigger.length} triggers, ${buckets.service.length} service-only, ${buckets.publicFacing.length} public-facing)`, true);

const justified = new Map(JUSTIFIED_PUBLIC.map(([name, guard, why]) => [name, { guard, why }]));
const unjustified = buckets.publicFacing.filter((name) => !justified.has(name));
suite.check(
  "every public-facing SECURITY DEFINER function is explicitly justified in this check",
  unjustified.length === 0,
  unjustified.join(", ") || `${buckets.publicFacing.length} justified`,
);

for (const [name, { guard, why }] of justified) {
  if (!buckets.publicFacing.includes(name)) continue;
  const row = all.rows.find((r) => r.proname === name);
  if (guard) {
    suite.check(`public-facing ${name} keeps its compensating guard (${guard})`, row !== undefined && row.prosrc.includes(guard), why);
  }
}

const staleJust = [...justified.keys()].filter((name) => !buckets.publicFacing.includes(name));
suite.check("no stale public-facing justifications (each still exists and is still public-facing)", staleJust.length === 0, staleJust.join(", ") || "none stale");

// the original reverse check, kept: admin-named functions must be aal2-gated or exempt
const adminNamed = all.rows.filter((r) => r.proname.includes("admin"));
const exemptNames = new Set(EXEMPTIONS.map(([name]) => name));
const ungated = adminNamed.filter((r) => !r.prosrc.includes("assert_admin_aal2") && !exemptNames.has(r.proname));
suite.check(
  `every admin-named SECURITY DEFINER function calls assert_admin_aal2() or is a documented exemption (${adminNamed.length} enumerated)`,
  ungated.length === 0,
  ungated.map((r) => r.proname).join(", ") || "all gated",
);

for (const [name, guard, why] of EXEMPTIONS) {
  const row = adminNamed.find((r) => r.proname === name);
  suite.check(`exemption exists and is still needed: ${name} (${why})`, row !== undefined, row ? "present" : "MISSING from pg_proc");
  if (row && guard) {
    suite.check(`exemption ${name} keeps its compensating guard (${guard})`, row.prosrc.includes(guard));
  }
}

const stale = [...exemptNames].filter((name) => !adminNamed.some((r) => r.proname === name));
suite.check("no stale exemptions (every exempted name still exists)", stale.length === 0, stale.join(", ") || "none stale");

await db.owner.end();
await stopServer();
suite.finish({ database: "embedded" });
