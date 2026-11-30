/** Reset-by-code database rules on real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";
const suite = createSuite("reset-code");
await startServer();
const db = await freshDb(); const o = db.owner; await seed(o);
await o.query("update auth.users set email_confirmed_at = now() where id = $1", [IDS.A]);
const c = await connect(db.url);
const svc = () => actAs(c, { role: "service_role" });
const q = async (sql, p = []) => (await c.query(sql, p)).rows[0];
await svc();
suite.check("confirmed account is found by email, any letter case", (await q("select public.confirmed_user_by_email('A@Shop.test') r")).r === IDS.A);
suite.check("unconfirmed account is not found", (await q("select public.confirmed_user_by_email('b@shop.test') r")).r === null);
suite.check("unknown email is not found", (await q("select public.confirmed_user_by_email('zz@x.test') r")).r === null);
suite.check("issue returns ok the first time", (await q("select public.issue_reset_code($1,'h1') r", [IDS.A])).r === "ok");
suite.check("a second code within 10 seconds is refused", (await q("select public.issue_reset_code($1,'h2') r", [IDS.A])).r === "cooldown");
suite.check("wrong hash is bad", (await q("select public.check_reset_code($1,'nope') r", [IDS.A])).r === "bad");
suite.check("the earlier refused code did not replace the first", (await q("select public.check_reset_code($1,'h2') r", [IDS.A])).r === "bad");
for (let i = 0; i < 3; i++) await c.query("select public.check_reset_code($1,'x')", [IDS.A]);
suite.check("five wrong guesses lock the code, even the right hash is then refused", (await q("select public.check_reset_code($1,'h1') r", [IDS.A])).r === "locked");
await o.query("update public.password_reset_codes set last_sent_at = now() - interval '11 seconds' where user_id=$1", [IDS.A]);
suite.check("after the wait a new code is issued and resets the attempts", (await q("select public.issue_reset_code($1,'h3') r", [IDS.A])).r === "ok");
suite.check("the old code no longer works", (await q("select public.check_reset_code($1,'h1') r", [IDS.A])).r === "bad");
suite.check("the right code works once", (await q("select public.check_reset_code($1,'h3') r", [IDS.A])).r === "ok");
suite.check("and is consumed", (await q("select public.check_reset_code($1,'h3') r", [IDS.A])).r === "none");
await o.query("update public.password_reset_codes set expires_at = now() where user_id=$1", [IDS.A]);
await o.query("select public.issue_reset_code($1,'h4')", [IDS.A]);
await o.query("update public.password_reset_codes set expires_at = now() - interval '1 second' where user_id=$1", [IDS.A]);
suite.check("an expired code is refused and removed", (await q("select public.check_reset_code($1,'h4') r", [IDS.A])).r === "expired");
await o.query("insert into auth.sessions (user_id) values ($1),($1),($2)", [IDS.A, IDS.B]);
suite.check("revoke removes all sessions of that user only", (await q("select public.revoke_user_sessions($1) n", [IDS.A])).n === 2 && Number((await o.query("select count(*) n from auth.sessions")).rows[0].n) === 1);
for (const who of [{ role: "anon" }, { role: "authenticated", sub: IDS.A }]) {
  await actAs(c, who);
  for (const s of ["select public.confirmed_user_by_email('a@shop.test')", `select public.issue_reset_code('${IDS.A}','h')`, `select public.check_reset_code('${IDS.A}','h')`, `select public.revoke_user_sessions('${IDS.A}')`, "select * from public.password_reset_codes"]) {
    const e = await expectError(c, s);
    suite.check(`${who.role} cannot run ${s.slice(7, 45)}`, /permission denied/.test(e ?? ""), e ?? "ALLOWED");
  }
}

// --- concurrency: single use and the guess cap hold under parallel connections ---
{
  await o.query("delete from public.password_reset_codes");
  await o.query("insert into public.password_reset_codes (user_id, code_hash, expires_at) values ($1,'good', now() + interval '10 minutes')", [IDS.A]);
  const conns = await Promise.all(Array.from({ length: 8 }, () => connect(db.url)));
  for (const k of conns) await actAs(k, { role: "service_role" });
  const res = await Promise.all(conns.map((k) => k.query("select public.check_reset_code($1,'good') r", [IDS.A]).then((r) => r.rows[0].r)));
  suite.check("8 parallel uses of the right code: exactly one succeeds", res.filter((r) => r === "ok").length === 1, JSON.stringify(res));
  await o.query("delete from public.password_reset_codes");
  await o.query("insert into public.password_reset_codes (user_id, code_hash, expires_at) values ($1,'good', now() + interval '10 minutes')", [IDS.A]);
  const bad = await Promise.all(conns.map((k) => k.query("select public.check_reset_code($1,'nope') r", [IDS.A]).then((r) => r.rows[0].r)));
  const used = (await o.query("select attempts from public.password_reset_codes where user_id = $1", [IDS.A])).rows[0].attempts;
  suite.check("8 parallel wrong guesses: attempts never pass the cap of 5", used === 5 && bad.filter((r) => r === "bad").length === 5, JSON.stringify({ used, bad }));
  suite.check("after the parallel guesses the right code is still refused (locked)", (await conns[0].query("select public.check_reset_code($1,'good') r", [IDS.A])).rows[0].r === "locked");
  await o.query("delete from public.password_reset_codes");
  const issues = await Promise.all(conns.map((k, i) => k.query("select public.issue_reset_code($1,$2) r", [IDS.A, "h" + i]).then((r) => r.rows[0].r)));
  suite.check("8 parallel resends: one issued, the rest in cooldown", issues.filter((r) => r === "ok").length === 1, JSON.stringify(issues));
  suite.check("only one code row exists", (await o.query("select count(*) n from public.password_reset_codes")).rows[0].n === "1");
  for (const k of conns) await k.end();
}
await c.end();
suite.finish();
await stopServer();
