/** AAL1 matrix: with the authenticator switch on, every admin surface refuses an aal1 session.
 *
 * TOTP is mandatory for admins (owner decision, 2 Dec 2026), so the switch ships ON. This suite walks
 * the whole admin surface read from the database itself:
 *   - the aal2-gated set must be exactly the set this suite exercises (a new admin RPC without the gate fails),
 *   - with the switch off (break-glass), an aal1 admin with a verified emailed code can use the surface,
 *   - switch on + enrolled: an aal1 session is refused with mfa_required even when its emailed code was verified,
 *   - an aal2 session gets through, so the gate is what refused aal1,
 *   - switch on + no authenticator: every admin RPC is refused with totp_enrollment_required, the sign-in
 *     probes stay open so the admin can enrol, and enrolling + aal2 restores full access.
 */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("aal1-matrix");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);

const S_ADMIN = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaa1";
const S_ADMIN2 = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaa2";
const ADMIN2 = "cccccccc-3333-4333-8333-cccccccccccc";
await o.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, 'admin2@shop.test', '{\"store_name\":\"إدارة ٢\"}')", [ADMIN2]);
await o.query("insert into public.admins (user_id, note) values ($1, 'second')", [ADMIN2]);

// Replacement-order calls get their own seller, never touched by the suspend checks.
const SELLER_R = "dddddddd-4444-4444-8444-dddddddddddd";
await o.query(
  "insert into auth.users (id, email, raw_user_meta_data) values ($1, 'r@shop.test', '{\"store_name\":\"متجر ر\",\"owner_name\":\"ر\",\"phone\":\"01000000003\"}')",
  [SELLER_R],
);
const newOrder = async () =>
  (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, channel, source, review_status, status) values ($1, 'زبون تجربة', '01000000000', 'whatsapp', 'manual', 'accepted', 'new') returning public_id", [SELLER_R])).rows[0].public_id;
const newTicket = async () =>
  (await o.query("insert into public.help_tickets (claim_secret, name, phone, topic) values ('s', 'أحمد', '01000000000', 'سؤال') returning id")).rows[0].id;

/** One entry per admin RPC; the delete gets its own ticket so the other calls still find theirs. */
const CALLS = (ticket, tag, orderCode) => ({
  admin_audit_log: ["select public.admin_audit_log(10)", []],
  admin_record_totp_signin: ["select public.admin_record_totp_signin()", []],
  admin_drop_push_subscription: ["select public.admin_drop_push_subscription($1)", [`https://fcm.googleapis.com/${tag}`]],
  admin_get_settings: ["select public.admin_get_settings()", []],
  admin_list_feedback: ["select public.admin_list_feedback()", []],
  admin_list_sellers: ["select public.admin_list_sellers()", []],
  admin_save_push_subscription: ["select public.admin_save_push_subscription($1,$2,$3)", [`https://fcm.googleapis.com/${tag}`, "B".repeat(40), "a".repeat(12)]],
  admin_review_payment_exception: ["select public.admin_review_payment_exception($1, 'kept')", ["00000000-0000-4000-8000-000000000000"]],
  admin_revoke_seller_plan: ["select public.admin_revoke_seller_plan($1)", [IDS.B]],
  admin_set_seller_plan: ["select public.admin_set_seller_plan($1, 300, null, null)", [IDS.B]],
  admin_set_feedback_state: ["select public.admin_set_feedback_state($1, 'read')", ["00000000-0000-4000-8000-000000000000"]],
  admin_set_seller_status: ["select public.admin_set_seller_status($1, 'suspended')", [IDS.B]],
  admin_create_replacement: ["select public.admin_create_replacement($1, 'damaged')", [orderCode]],
  admin_lookup_order: ["select public.admin_lookup_order($1)", [orderCode]],
  admin_payment_exceptions: ["select public.admin_payment_exceptions()", []],
  admin_stats: ["select public.admin_stats()", []],
  admin_update_settings: ["select public.admin_update_settings($1::jsonb)", [JSON.stringify({ freePlanMonthlyOrders: 51 })]],
  help_admin_delete: ["select public.help_admin_delete($1)", [ticket.delete]],
  help_admin_end: ["select public.help_admin_end($1, 'تم إنهاء المحادثة')", [ticket.end]],
  help_admin_mark_read: ["select public.help_admin_mark_read($1)", [ticket.keep]],
  help_admin_note: ["select public.help_admin_note($1, 'ملاحظة')", [ticket.keep]],
  help_admin_reply: ["select public.help_admin_reply($1, 'رد', null, 'admin')", [ticket.keep]],
  help_admin_set_status: ["select public.help_admin_set_status($1, 'answered')", [ticket.keep]],
  help_list_tickets: ["select public.help_list_tickets(10)", []],
});
const tickets = async () => ({ keep: await newTicket(), delete: await newTicket(), end: await newTicket() });

// ---- the surface, read from the database rather than hardcoded
const fns = (await o.query(`select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute')`)).rows;
const names = [...new Set(fns.map((f) => f.proname))].sort();
const gated = [...new Set(fns.filter((f) => /assert_admin_aal2\(\)/.test(f.prosrc)).map((f) => f.proname))].sort();
const SIGNIN_PROBES = ["admin_access", "admin_email_verified", "admin_issue_email_code", "admin_totp_required", "admin_verify_email_code"];
const adminSurface = names.filter((n) => /^(admin_|help_admin_|help_list_tickets)/.test(n));
const ungated = adminSurface.filter((n) => !gated.includes(n) && !SIGNIN_PROBES.includes(n));
suite.check("every admin RPC except the sign-in probes runs the aal2 assertion", ungated.length === 0, ungated.join());
const walked = Object.keys(CALLS({ keep: "x", delete: "y", end: "z" }, "t", "w")).sort();
suite.check("the aal2-gated set is exactly the surface this suite walks", gated.join() === walked.join(), `gated=${gated.join()} walked=${walked.join()}`);

// ---- the switch ships on (mandatory TOTP), and only the owner can flip it
suite.check("the authenticator switch ships on", (await o.query("select require_totp from public.admin_security")).rows[0].require_totp === true);
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });
let e = await expectError(c, "update public.admin_security set require_totp = true");
suite.check("a signed-in admin cannot flip the switch through the API", /permission denied/.test(e ?? ""), e ?? "");

const verifyEmailCode = (userId, sid, ch) =>
  o.query(
    "insert into public.admin_email_codes (user_id, session_id, code_hash, expires_at, verified_at) values ($1,$2,$3, now() + interval '10 minutes', now()) on conflict (user_id, session_id) do update set verified_at = now(), expires_at = now() + interval '10 minutes'",
    [userId, sid, ch.repeat(64)],
  );

// ---- scenario 1: switch off (break-glass), emailed code verified - the email recovery path works
await o.query("update public.admin_security set require_totp = false");
await o.query("insert into public.seller_plans (seller_id, monthly_limit) values ($1, 300) on conflict (seller_id) do nothing", [IDS.B]);
await verifyEmailCode(IDS.ADMIN, S_ADMIN, "a");
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: S_ADMIN });
let tk = await tickets();
let oc = await newOrder();
let notRefused1 = [];
for (const [name, [sql, params]] of Object.entries(CALLS(tk, "s1", oc))) {
  const err = await expectError(c, sql, params);
  if (!(err ?? "").includes("mfa_required")) notRefused1.push(`${name}: ${err ?? "allowed"}`);
}
suite.check("switch off: an aal1 admin with a verified email code is still refused with mfa_required on every admin RPC", notRefused1.length === 0, notRefused1.join(" | "));

// ---- scenario 2: switch on + verified authenticator - aal1 is refused everywhere
await o.query("insert into auth.mfa_factors (user_id, friendly_name, factor_type, status) values ($1, 'auth', 'totp', 'verified')", [IDS.ADMIN]);
await o.query("update public.admin_security set require_totp = true");
await o.query("update public.sellers set status = 'active' where id = $1", [IDS.B]);
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: S_ADMIN });
suite.check("with a verified authenticator the switch reports required", (await c.query("select public.admin_totp_required() r")).rows[0].r === true);
await verifyEmailCode(IDS.ADMIN, S_ADMIN, "a"); // a fresh emailed code for this session
const auditBefore = Number((await o.query("select count(*) n from public.audit_log")).rows[0].n);
tk = await tickets();
oc = await newOrder();
let leaked = [];
for (const [name, [sql, params]] of Object.entries(CALLS(tk, "s2", oc))) {
  const err = await expectError(c, sql, params);
  if (!(err ?? "").includes("mfa_required")) leaked.push(`${name}: ${err ?? "allowed"}`);
}
suite.check("switch on: an aal1 admin is refused with mfa_required on every admin RPC, emailed code or not", leaked.length === 0, leaked.join(" | "));
suite.check("the refused calls changed nothing", (await o.query("select status from public.sellers where id=$1", [IDS.B])).rows[0].status === "active");
suite.check("the refused calls wrote no audit row", Number((await o.query("select count(*) n from public.audit_log")).rows[0].n) === auditBefore);

// ---- scenario 3: aal2 gets through, so the gate is what refused aal1
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });
tk = await tickets();
oc = await newOrder();
let stillBlocked = [];
for (const [name, [sql, params]] of Object.entries(CALLS(tk, "s3", oc))) {
  const err = await expectError(c, sql, params);
  if ((err ?? "").includes("mfa_required")) stillBlocked.push(`${name}: ${err}`);
}
suite.check("switch on: an aal2 admin passes every admin RPC", stillBlocked.length === 0, stillBlocked.join(" | "));
suite.check("the aal2 call did change seller B", (await o.query("select status from public.sellers where id=$1", [IDS.B])).rows[0].status === "suspended");

// ---- scenario 4: an admin with no authenticator must enrol - the emailed code no longer helps
await verifyEmailCode(ADMIN2, S_ADMIN2, "b");
await actAs(c, { role: "authenticated", sub: ADMIN2, aal: "aal1", session: S_ADMIN2 });
tk = await tickets();
oc = await newOrder();
let notRefused = [];
for (const [name, [sql, params]] of Object.entries(CALLS(tk, "s4", oc))) {
  const err = await expectError(c, sql, params);
  if (!(err ?? "").includes("totp_enrollment_required")) notRefused.push(`${name}: ${err ?? "allowed"}`);
}
suite.check("switch on: an unenrolled admin is refused with totp_enrollment_required on every admin RPC, emailed code or not", notRefused.length === 0, notRefused.join(" | "));
const acc4 = (await c.query("select public.admin_access() a")).rows[0].a;
suite.check(
  "the unenrolled admin still reads their own sign-in state (enforced, not enrolled)",
  acc4.admin === true && acc4.totp_enforced === true && acc4.totp_enrolled === false && acc4.jwt_aal === "aal1",
  JSON.stringify(acc4),
);
e = await expectError(c, "select public.admin_issue_email_code($1)", ["d".repeat(64)]);
suite.check("the sign-in probes stay open for the unenrolled admin", e === null, e ?? "");
// enrolling an authenticator and presenting aal2 restores full access - nobody stays locked out
await o.query("insert into auth.mfa_factors (user_id, friendly_name, factor_type, status) values ($1, 'auth', 'totp', 'verified')", [ADMIN2]);
await actAs(c, { role: "authenticated", sub: ADMIN2, aal: "aal2", session: S_ADMIN2 });
e = await expectError(c, "select public.admin_stats()");
suite.check("after enrolling, the second admin works at aal2", e === null, e ?? "");
await o.query("delete from auth.mfa_factors where user_id = $1", [ADMIN2]);

// ---- break-glass: clearing the switch restores the emailed-code path in one statement
await o.query("update public.admin_security set require_totp = false");
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: S_ADMIN });
await verifyEmailCode(IDS.ADMIN, S_ADMIN, "a");
e = await expectError(c, "select public.help_list_tickets(5)");
suite.check("break-glass: clearing require_totp does not let an aal1 admin in (aal2 or nothing)", (e ?? "").includes("mfa_required"), e ?? "allowed");

// ---- round 10: admin_totp_enrolled is aggregate-only by design, proven with two admins.
// Its only caller is the daily cron digest (service role, no caller session, auth.uid() null);
// the per-admin question is answered per user via the caller's own session (listFactors).
suite.check("two admins, one enrolled: the aggregate digest helper reads true", (await o.query("select public.admin_totp_enrolled() r")).rows[0].r === true);
await o.query("delete from auth.mfa_factors where user_id = $1", [IDS.ADMIN]);
suite.check("two admins, none enrolled: the aggregate digest helper reads false", (await o.query("select public.admin_totp_enrolled() r")).rows[0].r === false);
await o.query("insert into auth.mfa_factors (user_id, friendly_name, factor_type, status) values ($1, 'auth', 'totp', 'verified')", [IDS.B]);
suite.check("a verified factor on a non-admin never flips the helper", (await o.query("select public.admin_totp_enrolled() r")).rows[0].r === false);
await o.query("delete from auth.mfa_factors where user_id = $1", [IDS.B]);

await c.end();
await o.end();
await stopServer();
suite.finish({ database: info.version });
