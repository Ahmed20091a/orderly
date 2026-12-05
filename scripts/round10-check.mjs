/** Round 10: emailed admin code, bound to the login session. Real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";
import { createHash } from "node:crypto";

const suite = createSuite("round10");
await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
// mandatory TOTP ships on; the emailed-code mechanism is exercised under break-glass
await o.query("update public.admin_security set require_totp = false");
const c = await connect(db.url);

// gateway-login session (authenticator, as PostgREST does), the settings-audit-check
// pattern: the 0144 trusted_actor() gate only attributes an actor when session_user
// is authenticator, so the admin.signed_in actor assertion below needs this
// session. actAs keeps working after the switch: it only resets the role and the
// claims, never the session user. The extra grants are needed because this script
// sets role anon (granted: PostgREST's authenticator is a member of all three API
// roles) and because actAs inserts the auth.sessions row for each new session
// after the switch, running as authenticator (in production GoTrue inserts session
// rows as authenticator). The select grant is needed too: actAs inserts with
// ON CONFLICT (id) DO NOTHING, and PostgreSQL requires SELECT for ON CONFLICT.
await o.query("do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login; end if; end $$");
await o.query("grant authenticated to authenticator");
await o.query("grant anon to authenticator");
await o.query("grant usage on schema auth to authenticator");
await o.query("grant insert on auth.sessions to authenticator");
await o.query("grant select on auth.sessions to authenticator");
await c.query("set session authorization authenticator");
await c.query("set role authenticated");

const S1 = "11111111-1111-4111-8111-111111111111";
const S2 = "22222222-2222-4222-8222-222222222222";
const h = (x) => createHash("sha256").update(x).digest("hex");
const as = (sub, session, aal) => actAs(c, { role: "authenticated", sub, session, aal });
const call = async (sql, p = []) => (await c.query(sql, p)).rows[0];

await actAs(c, { role: "owner" });
await o.query("insert into public.admins (user_id, note) values ($1, 'test')", [IDS.A]);

await as(IDS.A, S1);
suite.check("admin starts unverified", (await call("select public.admin_access() a")).a.aal === "aal1");
let e = await expectError(c, "select public.assert_admin_aal2()");
suite.check("admin actions refused before the code", /mfa_required/.test(e ?? ""), e ?? "");
suite.check("issue a code", (await call("select public.admin_issue_email_code($1) r", [h("code1")])).r === "ok");
suite.check("a second code right away is refused", (await call("select public.admin_issue_email_code($1) r", [h("code2")])).r === "too_soon");
suite.check("wrong code is refused", (await call("select public.admin_verify_email_code($1) r", [h("bad")])).r === "wrong");
suite.check("still unverified after a wrong code", (await call("select public.admin_access() a")).a.aal === "aal1");
suite.check("correct code is accepted", (await call("select public.admin_verify_email_code($1) r", [h("code1")])).r === "ok");
{
  const n = (await o.query("select count(*)::int n from public.audit_log where action = 'admin.signed_in' and actor_id = $1", [IDS.A])).rows[0].n;
  suite.check("a verified code writes exactly one admin.signed_in audit row", n === 1, `rows=${n}`);
  const w = (await o.query("select count(*)::int n from public.audit_log where action = 'admin.signed_in'")).rows[0].n;
  suite.check("a wrong code writes no sign-in row", w === 1, `rows=${w}`);
}
suite.check("session is verified, method email", (await call("select public.admin_access() a")).a.method === "email");
e = await expectError(c, "select public.assert_admin_aal2()");
suite.check("admin actions now allowed", e === null, e ?? "");
suite.check("the code cannot be used twice", (await call("select public.admin_verify_email_code($1) r", [h("code1")])).r === "no_code");

await as(IDS.A, S2);
suite.check("another session of the same admin is not verified", (await call("select public.admin_access() a")).a.aal === "aal1");
suite.check("the first session's code does not work in another session", (await call("select public.admin_verify_email_code($1) r", [h("code1")])).r === "no_code");

// lock after five wrong tries
await actAs(c, { role: "owner" });
await o.query("delete from public.admin_email_code_log");
await as(IDS.A, S2);
await call("select public.admin_issue_email_code($1) r", [h("good")]);
for (let i = 0; i < 5; i++) await call("select public.admin_verify_email_code($1) r", [h("x" + i)]);
suite.check("five wrong tries lock the code, even for the right value", (await call("select public.admin_verify_email_code($1) r", [h("good")])).r === "locked");

// expiry
await actAs(c, { role: "owner" });
await o.query("delete from public.admin_email_code_log");
await o.query("update public.admin_email_codes set expires_at = now() - interval '1 minute', attempts = 0 where session_id = $1", [S2]);
await as(IDS.A, S2);
suite.check("an expired code is refused", (await call("select public.admin_verify_email_code($1) r", [h("good")])).r === "expired");

// hourly cap
await actAs(c, { role: "owner" });
await o.query("delete from public.admin_email_code_log");
await o.query("insert into public.admin_email_code_log (user_id, created_at) select $1, now() - interval '10 minutes' from generate_series(1,6)", [IDS.A]);
await as(IDS.A, S2);
suite.check("more than six codes an hour is refused", (await call("select public.admin_issue_email_code($1) r", [h("z")])).r === "too_many");

// non admin
await as(IDS.B, S1);
suite.check("a non-admin cannot ask for a code", /forbidden/.test((await expectError(c, "select public.admin_issue_email_code($1)", [h("q")])) ?? ""));
suite.check("a non-admin cannot verify", /forbidden/.test((await expectError(c, "select public.admin_verify_email_code($1)", [h("q")])) ?? ""));
await actAs(c, { role: "anon" });
suite.check("anon cannot call the code functions", /permission denied/.test((await expectError(c, "select public.admin_issue_email_code($1)", [h("q")])) ?? ""));
await as(IDS.A, S1);
suite.check("the browser role cannot read the code table", /permission denied/.test((await expectError(c, "select * from public.admin_email_codes")) ?? ""));
await as(IDS.A, S1, "aal2");
suite.check("an authenticator session (aal2) still passes", (await expectError(c, "select public.assert_admin_aal2()")) === null);

await c.end();
await o.end();
await stopServer();
suite.finish();
