/** 0047: the rotation marker survives a crash and is service-only. Real PostgreSQL, fake data. */
import { startServer, stopServer, freshDb, expectError, createSuite } from "./lib/pg-harness.mjs";
const suite = createSuite("google-marker");
await startServer();
const db = await freshDb(); const o = db.owner;
const U = "99999999-0000-4000-8000-000000000001";
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data) values ($1,'g@x.test',now(),'{}')`, [U]);
const q = async (sql, p = []) => (await o.query(sql, p)).rows;
suite.check("no marker at first", (await q(`select public.google_rotation_pending($1) p`, [U]))[0].p === false);
await q(`select public.set_google_rotation($1, true)`, [U]);
suite.check("marker is set and remembered", (await q(`select public.google_rotation_pending($1) p`, [U]))[0].p === true);
await q(`select public.set_google_rotation($1, true)`, [U]);
suite.check("setting twice keeps one row", Number((await q(`select count(*) c from public.google_rotation_marker`))[0].c) === 1);
suite.check("a fresh marker is not listed as stuck yet", (await q(`select * from public.list_pending_google_rotations(10)`)).length === 0);
await q(`update public.google_rotation_marker set marked_at = now() - interval '20 minutes'`);
suite.check("an old marker is listed for the daily job", (await q(`select * from public.list_pending_google_rotations(10)`)).length === 1);
// 0071 fencing: a claim hands out a token, and only that token can finish the rotation
const t1 = (await q(`select public.claim_google_rotation($1) t`, [U]))[0].t;
suite.check("a claim returns a fencing token", typeof t1 === "string" && t1.length === 36);
suite.check("a second claim while the lease is live gets nothing", (await q(`select public.claim_google_rotation($1) t`, [U]))[0].t === null);
suite.check("a wrong token cannot finish", (await q(`select public.finish_google_rotation($1,$2) f`, [U, "00000000-0000-4000-8000-0000000000ff"]))[0].f === false);
suite.check("a refused finish leaves the marker and the claim intact", (await q(`select public.google_rotation_pending($1) p`, [U]))[0].p === true);
suite.check("the unfenced clear cannot remove a claimed marker", (await q(`select public.set_google_rotation($1,false) p`, [U]))[0].p === false);
await q(`update public.google_rotation_marker set claimed_at = now() - interval '20 minutes'`);
const t2 = (await q(`select public.claim_google_rotation($1) t`, [U]))[0].t;
suite.check("an expired lease can be re-claimed and yields a new token", typeof t2 === "string" && t2 !== t1);
suite.check("the stale holder's finish is refused", (await q(`select public.finish_google_rotation($1,$2) f`, [U, t1]))[0].f === false);
suite.check("the marker survives the stale finish", (await q(`select public.google_rotation_pending($1) p`, [U]))[0].p === true);
suite.check("the current holder's finish succeeds", (await q(`select public.finish_google_rotation($1,$2) f`, [U, t2]))[0].f === true);
suite.check("and the marker is gone", (await q(`select public.google_rotation_pending($1) p`, [U]))[0].p === false);
await q(`select public.set_google_rotation($1, true)`, [U]);
await q(`select public.set_google_rotation($1, false)`, [U]);
suite.check("clearing removes it", (await q(`select public.google_rotation_pending($1) p`, [U]))[0].p === false);
for (const role of ["anon", "authenticated"]) {
  await o.query(`set role ${role}`);
  const e1 = await expectError(o, `select public.google_rotation_pending('${U}')`);
  const e3 = await expectError(o, `select public.claim_google_rotation('${U}')`);
  const e4 = await expectError(o, `select public.finish_google_rotation('${U}', '00000000-0000-4000-8000-0000000000ff')`);
  const e2 = await expectError(o, `select * from public.google_rotation_marker`);
  await o.query(`reset role`);
  suite.check(`${role} cannot call the functions or read the table`, /permission denied/.test(e1 ?? "") && /permission denied/.test(e2 ?? "") && /permission denied/.test(e3 ?? "") && /permission denied/.test(e4 ?? ""), `${e1} | ${e2} | ${e3} | ${e4}`);
}
await q(`select public.set_google_rotation($1, true)`, [U]);
await q(`delete from auth.users where id=$1`, [U]);
suite.check("deleting the user removes the marker", Number((await q(`select count(*) c from public.google_rotation_marker`))[0].c) === 0);
suite.finish();
await stopServer();
