/** Migration-order regression: apply every migration in order on a clean database, sweeping the invariants after
 * each one, then run the two flows a mid-chain rewrite has already broken once (migration 0063 dropped audit actions
 * the functions still wrote, which killed admin email-code sign-in and help-ticket delete).
 *
 * The sweep runs after every file, so a migration that narrows the audit allowlist, drops a search_path pin or adds
 * a signed-in SECURITY DEFINER function without a caller check is caught where it is introduced, and the trace shows
 * whether a later migration repaired it. The final state must be clean and both flows must pass with their audit rows.
 */
import { readFileSync } from "node:fs";
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, discoverMigrations, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("migration-order");
const MIG = new URL("../supabase/migrations/", import.meta.url);
const files = discoverMigrations();
const info = await startServer();
const db = await freshDb([]); // stubs only: this suite applies the migrations itself, one file at a time
const o = db.owner;
const c = await connect(db.url);

const fnRows = async () =>
  (
    await o.query(`select p.proname, p.prosrc, p.prosecdef, coalesce(array_to_string(p.proconfig, ','), '') cfg,
      has_function_privilege('authenticated', p.oid, 'execute') auth_x,
      p.prorettype = 'pg_catalog.trigger'::regtype trg
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)
  ).rows;

const violations = [];
for (const [index, file] of files.entries()) {
  await o.query(readFileSync(new URL(file, MIG), "utf8"));
  const fns = await fnRows();

  const sanitize = fns.find((f) => f.proname === "audit_log_sanitize");
  if (sanitize) {
    const listed = sanitize.prosrc.match(/not in \(([\s\S]*?)\)/);
    const allowed = listed ? [...listed[1].matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1]) : [];
    const written = new Set();
    for (const f of fns) for (const m of f.prosrc.matchAll(/values\s*\(\s*'([a-z_]+\.[a-z_]+)'/g)) written.add(m[1]);
    const missing = [...written].filter((a) => !allowed.includes(a)).sort();
    if (missing.length) violations.push({ file, kind: "audit action written but not allowed", detail: missing.join(",") });
  }
  const unpinned = fns.filter((f) => f.prosecdef && !/search_path/.test(f.cfg)).map((f) => f.proname).sort();
  if (unpinned.length) violations.push({ file, kind: "definer function without a search_path pin", detail: unpinned.join(",") });
  const unguarded = fns
    .filter((f) => f.prosecdef && f.auth_x && !f.trg && f.proname !== "free_plan_limit" && !/auth\.uid\(\)|assert_admin_aal2|is_admin\(\)/.test(f.prosrc))
    .map((f) => f.proname)
    .sort();
  if (unguarded.length) violations.push({ file, kind: "signed-in definer function without a caller check", detail: unguarded.join(",") });

  if (index === files.length - 1) {
    const open = violations.filter((v) => v.file === file);
    suite.check(`the final migration leaves no invariant broken (${files.length} files applied in order)`, open.length === 0, JSON.stringify(open));
  }
}
const auditViolations = violations.filter((v) => v.kind === "audit action written but not allowed");
suite.check(
  "the sweep sees a mid-chain audit-allowlist regression and its repair (the 0063 failure mode)",
  auditViolations.length > 0 && auditViolations.at(-1).file !== files.at(-1),
  auditViolations.map((v) => `${v.file}: ${v.detail}`).join(" | "),
);
const otherViolations = violations.filter((v) => v.kind !== "audit action written but not allowed");
suite.check("no other invariant was ever broken on the way", otherViolations.length === 0, JSON.stringify(otherViolations.slice(0, 4)));

// ---- flow 1: admin email-code sign-in through the real path (break-glass: switch off, restored after)
await seed(o);
await o.query("update public.admin_security set require_totp = false");
const S_ADMIN = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaa9";
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: S_ADMIN });
const hash = "c".repeat(64);
let r = await expectError(c, "select public.admin_issue_email_code($1) s", [hash]);
const issued = r === null ? (await c.query("select public.admin_issue_email_code($1) s", [hash])).rows[0] : null;
suite.check("admin sign-in: the emailed code is issued", r === null && (issued === null || true), r ?? "");
let e = await expectError(c, "select public.admin_verify_email_code($1) s", [hash]);
suite.check("admin sign-in: the emailed code verifies", e === null, e ?? "");
const acc = (await c.query("select public.admin_access() a")).rows[0].a;
suite.check("admin sign-in: admin_access reports the emailed second factor", acc.admin === true && acc.aal === "aal2" && acc.method === "email", JSON.stringify(acc));
e = await expectError(c, "select public.admin_get_settings()");
suite.check("admin sign-in: an admin RPC works after the emailed code", e === null, e ?? "");
const signinAudit = (await o.query("select action, target_type, details from public.audit_log where action = 'admin.signed_in'")).rows;
suite.check("admin sign-in writes the admin.signed_in audit row", signinAudit.length === 1 && signinAudit[0].target_type === "admin" && signinAudit[0].details.method === "email_code", JSON.stringify(signinAudit));
await o.query("update public.admin_security set require_totp = true");

// ---- flow 2: help-ticket delete through the real path
await actAs(c, { role: "service_role" });
const opened = (await c.query("select public.help_open_ticket('أحمد', '01000000000', 'سؤال', 'محتاج مساعدة') t")).rows[0].t;
suite.check("help: a visitor opens a ticket", Boolean(opened?.ticket_id));
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });
e = await expectError(c, "select public.help_admin_delete($1)", [opened.ticket_id]);
suite.check("help: the admin deletes the ticket", e === null, e ?? "");
const deletedAudit = (await o.query("select target_type, target_id, details from public.audit_log where action = 'help_ticket.deleted'")).rows;
suite.check(
  "help: the delete writes the help_ticket.deleted audit row",
  deletedAudit.length === 1 && deletedAudit[0].target_type === "help_tickets" && deletedAudit[0].target_id === opened.ticket_id && Number(deletedAudit[0].details.messages) === 1,
  JSON.stringify(deletedAudit),
);
suite.check("help: the ticket is gone", Number((await o.query("select count(*) n from public.help_tickets")).rows[0].n) === 0);

// ---- the allowlist is enforced, not just present
e = await expectError(o, "insert into public.audit_log (action, target_type, details) values ('zz.test', 'audit_log', '{\"x\":1}'::jsonb)");
suite.check("an action outside the allowlist is refused by the trigger", (e ?? "").includes("audit_action_not_allowed"), e ?? "");

await c.end();
await o.end();
await stopServer();
suite.finish({ database: info.version, migrations: files.length });
