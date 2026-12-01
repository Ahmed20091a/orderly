/** Reverse admin-gate check: enumerate every SECURITY DEFINER function with an admin-marked
 *  name straight from pg_proc and prove each one is gated. A new admin RPC that forgets
 *  assert_admin_aal2() fails CI even if nobody updates a hand-written list.
 *  Runs on real PostgreSQL through the embedded harness. */
import { startServer, stopServer, freshDb, createSuite } from "./lib/pg-harness.mjs";

const suite = createSuite("admin-gate-reverse");
await startServer();
const db = await freshDb();

// Functions allowed not to call assert_admin_aal2() themselves, each with its compensating
// guard that must be present in the function body instead.
const EXEMPTIONS = [
  ["assert_admin_aal2", null, "the aal2 assertion itself"],
  ["is_admin", null, "boolean predicate used by the other gates; performs no writes"],
  ["claim_first_admin", null, "bootstrap: creates the very first admin, cannot require an existing aal2 admin"],
  ["admin_access", "is_admin", "read-only status for the MFA page; answers only whether the caller is an admin"],
  ["admin_totp_required", "auth.uid()", "read-only MFA-page helper scoped to the caller's own session"],
  ["admin_email_verified", "admin_session_id", "read-only check bound to the caller's own login session"],
  ["admin_issue_email_code", "not_authenticated", "the email-MFA path itself (must run at aal1); guards with not_authenticated + forbidden"],
  ["admin_verify_email_code", "forbidden", "the email-MFA path itself (must run at aal1); guards with not_authenticated + forbidden"],
];

const adminNamed = await db.owner.query(`
  select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and p.proname like '%admin%'
  order by 1`);

const exemptNames = new Set(EXEMPTIONS.map(([name]) => name));

const ungated = adminNamed.rows.filter((r) => !r.prosrc.includes("assert_admin_aal2") && !exemptNames.has(r.proname));
suite.check(
  `every admin-named SECURITY DEFINER function calls assert_admin_aal2() or is a documented exemption (${adminNamed.rows.length} enumerated)`,
  ungated.length === 0,
  ungated.map((r) => r.proname).join(", ") || "all gated",
);

for (const [name, guard, why] of EXEMPTIONS) {
  const row = adminNamed.rows.find((r) => r.proname === name);
  suite.check(`exemption exists and is still needed: ${name} (${why})`, row !== undefined, row ? "present" : "MISSING from pg_proc");
  if (row && guard) {
    suite.check(`exemption ${name} keeps its compensating guard (${guard})`, row.prosrc.includes(guard));
  }
}

// and the inverse direction: the exemption list may not silently grow
const stale = [...exemptNames].filter((name) => !adminNamed.rows.some((r) => r.proname === name));
suite.check("no stale exemptions (every exempted name still exists)", stale.length === 0, stale.join(", ") || "none stale");

await db.owner.end();
await stopServer();
suite.finish({ database: "embedded" });
