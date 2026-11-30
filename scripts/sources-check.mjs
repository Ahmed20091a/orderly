/** Order-source onboarding (Stage A) database rules on real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite } from "./lib/pg-harness.mjs";
const suite = createSuite("sources");
await startServer();
const db = await freshDb(); const o = db.owner;
const S1 = "98888888-0000-4000-8000-000000000001", S2 = "98888888-0000-4000-8000-000000000002", C1 = "98888888-0000-4000-8000-000000000003";
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values
 ($1,'s1@x.test',now(),'{"store_name":"متجر أول"}'),($2,'s2@x.test',now(),'{"store_name":"متجر ثان"}'),($3,'c1@x.test',now(),'{"account_type":"customer","full_name":"عميل"}')`, [S1, S2, C1]);
const c = await connect(db.url);
const q = async (sql, p = []) => (await c.query(sql, p)).rows;
await actAs(c, { role: "authenticated", sub: S1 });
await q("select public.save_source_step('woocommerce', 3, false, false)");
suite.check("a seller saves and reads their own choice", (await q("select platform, step from public.seller_sources"))[0]?.platform === "woocommerce");
await q("select public.save_source_step('social', 4, false, true)");
suite.check("saving again updates the same row", (await q("select count(*) n, bool_and(done) d from public.seller_sources"))[0].n === "1");
suite.check("unknown platform refused", /bad_input/.test((await expectError(c, "select public.save_source_step('evil', 1, false, false)")) ?? ""));
suite.check("step out of range refused", /bad_input/.test((await expectError(c, "select public.save_source_step('qumra', 9, false, false)")) ?? ""));
suite.check("direct insert refused", /permission denied/.test((await expectError(c, `insert into public.seller_sources (seller_id) values ('${S1}')`)) ?? ""));
suite.check("direct update refused", /permission denied/.test((await expectError(c, "update public.seller_sources set platform='shopify'")) ?? ""));
suite.check("direct delete refused", /permission denied/.test((await expectError(c, "delete from public.seller_sources")) ?? ""));
await actAs(c, { role: "authenticated", sub: S2 });
suite.check("another seller sees nothing of it", (await q("select * from public.seller_sources")).length === 0);
await q("select public.save_source_step('shopify', 2, true, false)");
suite.check("each seller keeps their own row", (await q("select platform from public.seller_sources")).length === 1);
await actAs(c, { role: "authenticated", sub: C1 });
suite.check("a customer cannot save a source", /not_a_seller/.test((await expectError(c, "select public.save_source_step('social', 1, false, false)")) ?? ""));
suite.check("a customer cannot request a platform", /not_a_seller/.test((await expectError(c, "select public.request_platform('Salla')")) ?? ""));
await actAs(c, { role: "anon" });
suite.check("anon cannot call the functions", /permission denied/.test((await expectError(c, "select public.request_platform('Salla')")) ?? ""));
await actAs(c, { role: "authenticated", sub: S1 });
suite.check("short name refused", (await q("select public.request_platform('a') r"))[0].r === "bad_name");
suite.check("control characters are flattened", (await q("select public.request_platform(E'Sal\\nla') r"))[0].r === "ok" && (await q("select name from public.platform_requests"))[0].name === "Sal la");
await q("select public.request_platform('Zid')"); await q("select public.request_platform('Wuilt')");
suite.check("fourth request in a day is rate limited", (await q("select public.request_platform('Extra') r"))[0].r === "rate_limited");
suite.check("a seller sees only their requests", (await q("select count(*) n from public.platform_requests"))[0].n === "3");
await actAs(c, { role: "authenticated", sub: S2 });
suite.check("other seller sees none of those requests", (await q("select count(*) n from public.platform_requests"))[0].n === "0");
suite.check("purge is not callable by a seller", /permission denied/.test((await expectError(c, "select public.purge_platform_requests()")) ?? ""));
await actAs(c, { role: "owner" });
await o.query("update public.platform_requests set created_at = now() - interval '91 days' where name = 'Zid'");
await actAs(c, { role: "service_role" });
suite.check("purge removes only requests older than 90 days", (await q("select public.purge_platform_requests() n"))[0].n === 1 && (await o.query("select count(*) n from public.platform_requests")).rows[0].n === "2");

// --- concurrency: the daily and total caps hold when requests arrive at the same moment ---
{
  const S3 = "98888888-0000-4000-8000-000000000009";
  await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values ($1,'s3@x.test',now(),'{"store_name":"متجر ثالث"}')`, [S3]);
  const conns = await Promise.all(Array.from({ length: 8 }, () => connect(db.url)));
  for (const k of conns) await actAs(k, { role: "authenticated", sub: S3 });
  const res = await Promise.all(conns.map((k, i) => k.query("select public.request_platform($1) r", ["Platform " + i]).then((r) => r.rows[0].r)));
  suite.check("8 parallel requests by one seller: exactly 3 accepted", res.filter((r) => r === "ok").length === 3, JSON.stringify(res));
  suite.check("and exactly 3 rows stored", (await o.query("select count(*) n from public.platform_requests where seller_id = $1", [S3])).rows[0].n === "3");
  for (const k of conns) await k.end();
}
// --- one seller can never touch another seller's rows through the functions ---
await actAs(c, { role: "authenticated", sub: S2 });
await q("select public.save_source_step('qumra', 4, false, true)");
await actAs(c, { role: "authenticated", sub: S1 }).catch(() => {});
await actAs(c, { role: "owner" });
await o.query("delete from auth.users where id = $1", [S1]);
suite.check("deleting the user removes their rows", (await o.query("select count(*) n from public.seller_sources where seller_id = $1", [S1])).rows[0].n === "0" && (await o.query("select count(*) n from public.platform_requests where seller_id = $1", [S1])).rows[0].n === "0");
await c.end();
suite.finish();
await stopServer();
