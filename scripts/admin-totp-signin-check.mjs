/** 0142 admin.signed_in for the authenticator path.
 *
 *  A successful TOTP sign-in must write one admin.signed_in row (method totp) that matches the
 *  shape the emailed-code rows already use; a session that never reached aal2 (a wrong or expired
 *  code) must write nothing; a repeated call on the same session must not write a second row; and
 *  the sanitizer must still refuse a made-up method.
 */
import { startServer, stopServer, freshDb, connect, actAs, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("admin-totp-signin");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);

// gateway-login session (authenticator, as PostgREST does), the settings-audit-check
// pattern: the 0144 trusted_actor() gate only attributes an actor when session_user
// is authenticator, so the actor assertion in section 2 needs this session. actAs
// keeps working after the switch: it only resets the role and the claims, never
// the session user. The two extra grants are needed because actAs inserts the
// auth.sessions row for each new session after the switch, running as
// authenticator (in production GoTrue inserts session rows as authenticator).
// The select grant is needed too: actAs inserts with ON CONFLICT (id) DO
// NOTHING, and PostgreSQL requires SELECT on the table for ON CONFLICT.
await o.query("do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login; end if; end $$");
await o.query("grant authenticated to authenticator");
await o.query("grant usage on schema auth to authenticator");
await o.query("grant insert on auth.sessions to authenticator");
await o.query("grant select on auth.sessions to authenticator");
await c.query("set session authorization authenticator");
await c.query("set role authenticated");

const S_ADMIN = "bbbbbbbb-1111-4111-8111-bbbbbbbbbbb1";
const S_ADMIN2 = "bbbbbbbb-1111-4111-8111-bbbbbbbbbbb2";

// the admin has a verified authenticator, which is what the mandatory-TOTP policy expects
await o.query(
  "insert into auth.mfa_factors (id, user_id, factor_type, status) values (gen_random_uuid(), $1, 'totp', 'verified')",
  [IDS.ADMIN],
);

const rows = async () =>
  (await o.query("select id, action, actor_id, target_type, target_id, details from public.audit_log where action = 'admin.signed_in' order by id")).rows;
const call = async (who) => {
  await actAs(c, who);
  return (await c.query("select public.admin_record_totp_signin() as r")).rows[0].r;
};

// 1. a session that never reached aal2 writes nothing: this is the failed-code case, because a
//    rejected code leaves the session at aal1
const e = await (async () => {
  await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: S_ADMIN });
  try {
    await c.query("select public.admin_record_totp_signin()");
    return null;
  } catch (error) {
    return error.message;
  }
})();
suite.check("an aal1 session (failed code) is refused", /mfa_required/.test(e ?? ""), e ?? "no error");
suite.check("an aal1 session writes no sign-in row", (await rows()).length === 0, `rows=${(await rows()).length}`);

// 2. the accepted code: aal2 writes exactly one row, in the same shape the email_code rows use
const first = await call({ role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });
let written = await rows();
suite.check("an aal2 session writes one sign-in row", first === "ok" && written.length === 1, `result=${first} rows=${written.length}`);
suite.check(
  "the row is action admin.signed_in with method totp, target admin, target_id the admin user",
  written.length === 1 &&
    written[0].action === "admin.signed_in" &&
    written[0].details.method === "totp" &&
    written[0].target_type === "admin" &&
    written[0].target_id === IDS.ADMIN &&
    written[0].actor_id === IDS.ADMIN,
  JSON.stringify(written[0] ?? {}),
);

// 3. a second call on the same session (double submit, reload, second tab) writes nothing more
const again = await call({ role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });
suite.check("the same session does not write a second row", again === "already" && (await rows()).length === 1, `result=${again} rows=${(await rows()).length}`);

// 4. a different session is a different sign-in
const other = await call({ role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN2 });
suite.check("another session writes its own row", other === "ok" && (await rows()).length === 2, `result=${other} rows=${(await rows()).length}`);

// 5. a non-admin at aal2 is refused and writes nothing
const S_PLAIN = "bbbbbbbb-1111-4111-8111-bbbbbbbbbbb3";
const plain = await (async () => {
  await actAs(c, { role: "authenticated", sub: IDS.NOADMIN, aal: "aal2", session: S_PLAIN });
  try {
    await c.query("select public.admin_record_totp_signin()");
    return null;
  } catch (error) {
    return error.message;
  }
})();
suite.check("a non-admin is refused", /forbidden/.test(plain ?? ""), plain ?? "no error");
suite.check("a non-admin writes no row", (await rows()).length === 2, `rows=${(await rows()).length}`);

// 6. the sanitizer still guards the details: email_code stays valid, a made-up method does not
const insert = (method) =>
  o.query("insert into public.audit_log (action, actor_id, target_type, target_id, details) values ('admin.signed_in', $1::uuid, 'admin', $2::text, $3::jsonb)", [
    IDS.ADMIN,
    IDS.ADMIN,
    JSON.stringify({ method }),
  ]);
let bad = null;
try {
  await insert("bogus");
} catch (error) {
  bad = error.message;
}
suite.check("a made-up method is rejected by the sanitizer", /audit_details_rejected/.test(bad ?? ""), bad ?? "no error");
await insert("email_code");
suite.check("the emailed-code method still inserts", true);

await c.end();
await stopServer();
suite.finish();
