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
await q(`select public.set_google_rotation($1, false)`, [U]);
suite.check("clearing removes it", (await q(`select public.google_rotation_pending($1) p`, [U]))[0].p === false);
for (const role of ["anon", "authenticated"]) {
  await o.query(`set role ${role}`);
  const e1 = await expectError(o, `select public.google_rotation_pending('${U}')`);
  const e2 = await expectError(o, `select * from public.google_rotation_marker`);
  await o.query(`reset role`);
  suite.check(`${role} cannot call the functions or read the table`, /permission denied/.test(e1 ?? "") && /permission denied/.test(e2 ?? ""), `${e1} | ${e2}`);
}
await q(`select public.set_google_rotation($1, true)`, [U]);
await q(`delete from auth.users where id=$1`, [U]);
suite.check("deleting the user removes the marker", Number((await q(`select count(*) c from public.google_rotation_marker`))[0].c) === 0);
suite.finish();
await stopServer();
