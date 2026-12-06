/** Problem 24 probe: the admin surface must not be reachable from a direct
 *  database session that forges request.jwt.claims.
 *
 *  Before 0146 is_admin() and assert_admin_aal2() read auth.uid() and the aal
 *  claim straight from request.jwt.claims, so a session on the owner connection
 *  could claim to be the admin with aal2 and call every admin function. After
 *  0146 the gate also requires session_user = 'authenticator', which is what
 *  PostgREST uses; a direct session cannot produce it.
 *
 *  Cases:
 *   F1..F4 direct + forged claims -> admin functions refused (forbidden)
 *   F5     direct + forged claims -> is_admin() is false
 *   F6     direct session -> audit_log insert refused
 *   G1     API session (authenticator), admin, aal2 -> admin functions work
 *   G2     API session, admin, aal1 -> mfa_required
 *   G3     API session, non-admin, aal2 -> forbidden
 *   G4     API session, admin, aal1 + verified emailed code -> still mfa_required
 *          (the emailed-code bypass is gone)
 */
import { startServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("admin-claim-forgery");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
console.log(`[admin-claim-forgery] server: ${info.version}`);

const has0146 = (await o.query("select to_regproc('public.is_trusted_session') as f")).rows[0].f !== null;
console.log(`[admin-claim-forgery] mode: ${has0146 ? "AFTER (0146 applied)" : "BEFORE (0146 not present)"}`);

// A real API session: PostgREST logs in as authenticator, then SET ROLE authenticated.
await o.query(`
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'authenticator') then
      create role authenticator login password 'authenticator' noinherit;
    end if;
  end $$;
  grant anon, authenticated, service_role to authenticator;`);
const gwUrl = db.url.replace(/\/\/[^@]+@/, "//authenticator:authenticator@");
const gw = await connect(gwUrl);

const forged = { role: "authenticated", sub: IDS.ADMIN, aal: "aal2" };
const adminCall = "select public.admin_stats()";

// F1..F4 — direct owner connection that pretends to be the admin with aal2.
await actAs(o, forged);
const direct = (await o.query("select session_user, current_user, auth.uid() as uid")).rows[0];
console.log(`[admin-claim-forgery] forged session: session_user=${direct.session_user} current_user=${direct.current_user} auth.uid()=${direct.uid}`);
for (const [title, sql] of [
  ["F1 admin_stats() from a direct forged session", "select public.admin_stats()"],
  ["F2 admin_list_sellers() from a direct forged session", "select * from public.admin_list_sellers()"],
  ["F3 admin_audit_log(10) from a direct forged session", "select * from public.admin_audit_log(10)"],
  ["F4 help_list_tickets(10) from a direct forged session", "select * from public.help_list_tickets(10)"],
]) {
  const err = await expectError(o, sql);
  suite.check(title, Boolean(err) && /forbidden/.test(err), err ?? "no error (admin call succeeded)");
}
{
  const r = await o.query("select public.is_admin() as admin");
  suite.check("F5 is_admin() is false for a direct forged session", r.rows[0].admin === false, `is_admin=${r.rows[0].admin}`);
}
{
  const err = await expectError(o, "insert into public.audit_log (action, target_type, target_id, details) values ('order.edited','order','x','{}'::jsonb)");
  suite.check("F6 audit_log insert refused from a direct session", Boolean(err) && /audit_direct_write_forbidden/.test(err), err ?? "insert succeeded");
}
await actAs(o, { role: "owner" });

// G1 — the real API path must keep working for the admin with aal2.
await actAs(gw, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2" });
{
  const err = await expectError(gw, adminCall);
  suite.check("G1 admin_stats() works from an API session (admin, aal2)", err === null, err ?? "ok");
  const acc = (await gw.query("select public.admin_access() as a")).rows[0].a;
  suite.check("G1b admin_access() reports admin + totp", acc.admin === true && acc.method === "totp", JSON.stringify(acc));
}

// G2 — an API session that has not finished two-factor is refused.
await actAs(gw, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1" });
{
  const err = await expectError(gw, adminCall);
  suite.check("G2 admin_stats() refused at aal1 (mfa_required)", Boolean(err) && /mfa_required/.test(err), err ?? "no error");
}

// G3 — a signed-in non-admin is refused.
await actAs(gw, { role: "authenticated", sub: IDS.NOADMIN, aal: "aal2" });
{
  const err = await expectError(gw, adminCall);
  suite.check("G3 admin_stats() refused for a non-admin (forbidden)", Boolean(err) && /forbidden/.test(err), err ?? "no error");
}

// G4 — a verified emailed code no longer stands in for aal2.
{
  const session = "44444444-4444-4444-8444-444444444444";
  await o.query("insert into auth.sessions (id, user_id) values ($1,$2) on conflict (id) do nothing", [session, IDS.ADMIN]);
  await o.query(
    "insert into public.admin_email_codes (user_id, session_id, code_hash, expires_at, verified_at) values ($1,$2,$3, now() + interval '10 minutes', now()) on conflict (user_id, session_id) do update set verified_at = now()",
    [IDS.ADMIN, session, "0".repeat(64)],
  );
  await actAs(gw, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session });
  const verified = (await gw.query("select public.admin_email_verified() as v")).rows[0].v;
  const err = await expectError(gw, adminCall);
  suite.check(
    "G4 verified emailed code does not replace aal2",
    Boolean(err) && /mfa_required/.test(err),
    `email_verified=${verified} err=${err ?? "no error"}`,
  );
}

suite.finish({ server: info.version, mode: has0146 ? "after-0146" : "before-0146" });
await gw.end();
await o.end();
