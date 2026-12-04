/** Admin / MFA integration tests: authorization is enforced inside PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("admin-mfa");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const auditBase = Number((await o.query("select coalesce(max(id), 0) m from public.audit_log")).rows[0].m); // the seed edits platform_settings directly and the trigger audits that
const c = await connect(db.url);

const S_ADMIN = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const S_NOADMIN = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";
const actors = [
  { name: "normal user (aal1)", who: { role: "authenticated", sub: IDS.NOADMIN, aal: "aal1", session: S_NOADMIN }, expect: "forbidden" },
  { name: "normal user with aal2", who: { role: "authenticated", sub: IDS.NOADMIN, aal: "aal2", session: S_NOADMIN }, expect: "forbidden" },
  { name: "admin without MFA (aal1)", who: { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: S_ADMIN }, expect: "totp_enrollment_required" },
  { name: "authenticated role without a user", who: { role: "authenticated" }, expect: "not_authenticated" },
  { name: "admin with MFA (aal2)", who: { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN }, expect: null },
];
const rpcs = [
  ["admin_stats()", []],
  ["admin_list_sellers()", []],
  ["admin_audit_log(10)", []],
  ["admin_get_settings()", []],
  ["admin_set_seller_status($1, 'suspended')", [IDS.B]],
  ["admin_update_settings($1::jsonb)", [JSON.stringify({ freePlanMonthlyOrders: 7 })]],
];

for (const rpc of rpcs) {
  for (const actor of actors) {
    await actAs(c, actor.who);
    const e = await expectError(c, `select * from public.${rpc[0]}`, rpc[1]);
    const ok = actor.expect === null ? e === null : (e ?? "").includes(actor.expect);
    suite.check(`${rpc[0].split("(")[0]} as ${actor.name}`, ok, e ?? "allowed");
  }
}
await actAs(c, { role: "anon" });
for (const rpc of rpcs) {
  const e = await expectError(c, `select * from public.${rpc[0]}`, rpc[1]);
  suite.check(`${rpc[0].split("(")[0]} as anon is denied`, /permission denied/.test(e ?? ""), e ?? "allowed");
}

// refused calls changed nothing; the one allowed set_status did
const sellerB = (await o.query("select status from public.sellers where id=$1", [IDS.B])).rows[0].status;
suite.check("only the aal2 admin call changed seller B (suspended)", sellerB === "suspended");
await o.query("update public.sellers set status='active' where id=$1", [IDS.B]);
const audits = (await o.query("select action, actor_id, actor_email, details from public.audit_log where id > $1 order by id", [auditBase])).rows;
suite.check("exactly 2 audit rows from the 2 allowed mutations", audits.length === 2, audits.map((a) => a.action).join(","));
suite.check("audit rows store no email and no free-form personal data", audits.every((a) => a.actor_email === null));

// settings allowlist
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });
await c.query("select public.admin_update_settings($1::jsonb)", [JSON.stringify({ freePlanMonthlyOrders: 9, platformName: "X", evil: "<script>", is_admin: true, supportWhatsapp: "+20 100-0000" })]);
const settings = (await c.query("select public.admin_get_settings() s")).rows[0].s;
suite.check("settings keep only allowlisted keys", Object.keys(settings).sort().join() === "freePlanMonthlyOrders,maintenanceMode,platformName,supportAgentName,supportWelcome,supportWhatsapp", Object.keys(settings).join());
suite.check("settings values are sanitized", settings.supportWhatsapp === "+201000000", settings.supportWhatsapp);
let e = await expectError(c, "select public.admin_update_settings($1::jsonb)", [JSON.stringify({ freePlanMonthlyOrders: 0 })]);
suite.check("invalid settings are rejected", (e ?? "").includes("invalid_settings"), e ?? "");
e = await expectError(c, "select public.admin_set_seller_status($1, 'owner')", [IDS.B]);
suite.check("invalid seller status is rejected", (e ?? "").includes("invalid_status"), e ?? "");

// admin_access
await actAs(c, { role: "authenticated", sub: IDS.NOADMIN, aal: "aal2", session: S_NOADMIN });
let acc = (await c.query("select public.admin_access() a")).rows[0].a;
suite.check("admin_access: normal user is not admin", acc.admin === false);
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: S_ADMIN });
acc = (await c.query("select public.admin_access() a")).rows[0].a;
suite.check("admin_access: admin at aal1 reports aal1", acc.admin === true && acc.aal === "aal1");
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });
acc = (await c.query("select public.admin_access() a")).rows[0].a;
suite.check("admin_access: admin at aal2 reports aal2", acc.admin === true && acc.aal === "aal2");

// ---- audit log ----------------------------------------------------------
await actAs(c, { role: "service_role" });
e = await expectError(c, "update public.audit_log set action='x'");
suite.check("service_role cannot UPDATE audit_log", e !== null, e ?? "");
e = await expectError(c, "truncate public.audit_log");
suite.check("service_role cannot TRUNCATE audit_log", e !== null, e ?? "");
e = await expectError(c, "insert into public.audit_log (action, target_type, target_id, details) values ('settings.updated','platform_settings','platform', $1::jsonb)", [JSON.stringify({ password: "hunter2" })]);
suite.check("audit insert with a password key is rejected", (e ?? "").includes("audit_details_rejected"), e ?? "");
for (const key of ["access_token", "phone", "customer_address", "email", "service_role_key", "Authorization"]) {
  e = await expectError(c, "insert into public.audit_log (action, target_type, target_id, details) values ('settings.updated','platform_settings','platform', $1::jsonb)", [JSON.stringify({ nested: { [key]: "v" } })]);
  suite.check(`audit insert with nested key "${key}" is rejected`, (e ?? "").includes("audit_details_rejected"), e ?? "");
}
await c.query("insert into public.audit_log (action, actor_email, target_type, target_id, details) values ('settings.updated', 'leak@x.test', 'platform_settings', 'platform', $1::jsonb)", [JSON.stringify({ freePlanMonthlyOrders: 3 })]);
await actAs(c, { role: "owner" });
const leaked = (await c.query("select actor_email from public.audit_log where action='settings.updated' and details = '{\"freePlanMonthlyOrders\": 3}'::jsonb")).rows[0];
suite.check("actor_email is forced to NULL on insert", leaked.actor_email === null);

// misconfiguration drill: even if DELETE were granted to service_role, the flag is not enough
await o.query("grant delete on public.audit_log to service_role");
await actAs(c, { role: "service_role" });
await c.query("select set_config('orderly.audit_maintenance','on',false)");
e = await expectError(c, "delete from public.audit_log");
suite.check("a non-owner role cannot use the maintenance flag even with DELETE granted", (e ?? "").includes("audit_log_is_append_only"), e ?? "");
await c.query("select set_config('orderly.audit_maintenance','off',false)");
await actAs(c, { role: "owner" });
await o.query("revoke delete on public.audit_log from service_role");

e = await expectError(o, "delete from public.audit_log");
suite.check("even the owner cannot delete directly (only through audit_log_purge)", (e ?? "").includes("audit_log_is_append_only"), e ?? "");
e = await expectError(o, "truncate public.audit_log");
suite.check("even the owner cannot TRUNCATE directly", (e ?? "").includes("audit_log_is_append_only"), e ?? "");
e = await expectError(o, "select public.audit_log_purge(interval '10 days')");
suite.check("purge refuses retention under 90 days", (e ?? "").includes("retention_too_short"), e ?? "");
await o.query("alter table public.audit_log disable trigger audit_log_sanitize_insert");
await o.query("insert into public.audit_log (action, created_at) values ('old.row', now() - interval '200 days')");
await o.query("alter table public.audit_log enable trigger audit_log_sanitize_insert");
const removed = (await o.query("select public.audit_log_purge(interval '120 days') n")).rows[0].n;
suite.check("owner purge removes only rows older than the retention", Number(removed) === 1, `removed=${removed}`);
const after = (await o.query("select action from public.audit_log where action in ('old.row','audit.purged')")).rows.map((r) => r.action).sort().join();
suite.check("the purge itself is recorded in the audit log", after === "audit.purged", after);
const flag = (await o.query("select current_setting('orderly.audit_maintenance', true) f")).rows[0].f;
suite.check("maintenance flag is switched off again after the purge", flag !== "on", String(flag));

// ---- first admin bootstrap ---------------------------------------------
await c.end();
await o.end();
let wins = 0;
let adminRows = 0;
const ROUNDS = 5;
const CALLERS = 12;
for (let round = 0; round < ROUNDS; round += 1) {
  const fresh = await freshDb();
  const users = Array.from({ length: CALLERS }, (_, i) => `aaaaaaaa-0000-4000-8000-${String(round * 100 + i).padStart(12, "0")}`);
  for (const [i, id] of users.entries()) await fresh.owner.query("insert into auth.users (id,email) values ($1,$2)", [id, `u${i}@x.test`]);
  const conns = await Promise.all(users.map(() => connect(fresh.url)));
  for (const k of conns) await actAs(k, { role: "service_role" });
  const results = await Promise.all(conns.map((k, i) => k.query("select public.claim_first_admin($1) ok", [users[i]]).then((r) => r.rows[0].ok)));
  wins += results.filter(Boolean).length;
  adminRows += Number((await fresh.owner.query("select count(*) n from public.admins")).rows[0].n);
  const logged = Number((await fresh.owner.query("select count(*) n from public.audit_log where action='admin.bootstrap'")).rows[0].n);
  if (round === 0) {
    suite.check("bootstrap writes exactly one audit row (no email)", logged === 1);
    const again = (await conns[0].query("select public.claim_first_admin($1) ok", [users[1]])).rows[0].ok;
    suite.check("a later claim is refused once an admin exists", again === false);
    // Any of the 12 concurrent callers can win the bootstrap race. Picking a fixed user (it used to be users[5])
    // made this check flaky: when the fixed user was the winner, the insert hit admins_pkey before the
    // single-bootstrap index and the check failed for the wrong reason. Pick a caller that did not win.
    const winner = results.findIndex(Boolean);
    const loser = users[(winner + 1) % users.length];
    const direct = await expectError(fresh.owner, "insert into public.admins (user_id, is_bootstrap) values ($1, true)", [loser]);
    suite.check("unique index alone blocks a second bootstrap row", (direct ?? "").includes("admins_single_bootstrap"), direct ?? "");
    const unknown = await expectError(conns[2], "select public.claim_first_admin('99999999-9999-4999-8999-999999999999')");
    suite.check("claiming for an unknown user id is rejected", (unknown ?? "").includes("unknown_user"), unknown ?? "");
    await actAs(conns[3], { role: "authenticated", sub: users[3] });
    const asUser = await expectError(conns[3], "select public.claim_first_admin($1)", [users[3]]);
    suite.check("a signed-in user cannot call claim_first_admin", /permission denied/.test(asUser ?? ""), asUser ?? "");
  }
  for (const k of conns) await k.end();
  await fresh.owner.end();
}
suite.check(`bootstrap race: ${ROUNDS} rounds x ${CALLERS} concurrent connections produced exactly ${ROUNDS} winners`, wins === ROUNDS, `winners=${wins}`);
suite.check("bootstrap race: exactly one admin row per database", adminRows === ROUNDS, `rows=${adminRows}`);

await stopServer();
suite.finish({ database: info.version });
