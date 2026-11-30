/** Pull mode (0033) on real PostgreSQL: secrecy, ownership, cursor, due list, cleanup. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite } from "./lib/pg-harness.mjs";
const suite = createSuite("pull");
await startServer();
const db = await freshDb(); const o = db.owner;
const S1 = "98888888-0000-4000-8000-000000000001", S2 = "98888888-0000-4000-8000-000000000002", C1 = "98888888-0000-4000-8000-000000000003";
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values
 ($1,'q1@x.test',now(),'{"store_name":"متجر أول"}'),($2,'q2@x.test',now(),'{"store_name":"متجر ثان"}'),($3,'qc@x.test',now(),'{"account_type":"customer","full_name":"عميل"}')`, [S1, S2, C1]);
const c = await connect(db.url);
const q = async (sql, p = []) => (await c.query(sql, p)).rows;
const SEALED = "y".repeat(60);
const cust = JSON.stringify({ name: "منى", phone: "01012345678", address: "شارع 1" });
const items = JSON.stringify([{ name: "قميص", quantity: 1, price: 100 }]);

await actAs(c, { role: "service_role" });
suite.check("customer account refused", /bad_input/.test((await expectError(c, "select public.save_platform_pull($1,'shopify','shop-a.myshopify.com',$2)", [C1, SEALED])) ?? ""));
suite.check("only shopify is accepted", /bad_input/.test((await expectError(c, "select public.save_platform_pull($1,'woocommerce','shop-a.myshopify.com',$2)", [S1, SEALED])) ?? ""));
for (const bad of ["evil.com", "shop-a.myshopify.com.evil.com", "127.0.0.1", "Shop.myshopify.com"]) {
  suite.check(`host refused: ${bad}`, /violates/.test((await expectError(c, "select public.save_platform_pull($1,'shopify',$2,$3)", [S1, bad, SEALED])) ?? ""));
}
await q("select public.save_platform_pull($1,'shopify','shop-a.myshopify.com',$2)", [S1, SEALED]);
await q("select public.save_platform_pull($1,'shopify','shop-b.myshopify.com',$2)", [S2, SEALED]);
const job = (await q("select public.get_platform_pull($1,'shopify') r", [S1]))[0].r;
suite.check("job has token, host, sealed, since", /^[0-9a-f]{32}$/.test(job.token) && job.host === "shop-a.myshopify.com" && job.sealed === SEALED && !!job.since);
suite.check("pull-only connection exists and its web address has no usable secret", (await o.query("select sealed from public.platform_connections where seller_id=$1", [S1])).rows[0].sealed.startsWith("pull-only"));
suite.check("ingest through the pull token works and dedupes", (await q("select public.ingest_platform_order($1,'shopify','5001',$2::jsonb,$3::jsonb,0,0) r", [job.token, cust, items]))[0].r === "created" && (await q("select public.ingest_platform_order($1,'shopify','5001',$2::jsonb,$3::jsonb,0,0) r", [job.token, cust, items]))[0].r === "duplicate");
suite.check("never-synced stores are due", (await q("select * from public.list_due_platform_pulls()")).length === 2);
const before = new Date(job.since);
await q("select public.finish_platform_pull($1,'shopify','ok',$2)", [S1, new Date(before.getTime() + 60000).toISOString()]);
const after = (await q("select public.get_platform_pull($1,'shopify') r", [S1]))[0].r;
suite.check("cursor moves forward after ok", new Date(after.since) > before);
await q("select public.finish_platform_pull($1,'shopify','ok',$2)", [S1, new Date(before.getTime() - 3600000).toISOString()]);
suite.check("cursor never moves back", new Date((await q("select public.get_platform_pull($1,'shopify') r", [S1]))[0].r.since).getTime() === new Date(after.since).getTime());
await q("select public.finish_platform_pull($1,'shopify','error',$2)", [S1, new Date(before.getTime() + 999999999).toISOString()]);
suite.check("cursor does not move after an error", new Date((await q("select public.get_platform_pull($1,'shopify') r", [S1]))[0].r.since).getTime() === new Date(after.since).getTime());
await q("select public.finish_platform_pull($1,'shopify','ok',$2)", [S1, new Date(Date.now() + 86400000).toISOString()]);
suite.check("cursor never jumps into the future", new Date((await q("select public.get_platform_pull($1,'shopify') r", [S1]))[0].r.since).getTime() <= Date.now() + 1000);
suite.check("a store synced just now is not due, the other still is", (await q("select seller_id from public.list_due_platform_pulls()")).map((r) => r.seller_id).join() === S2);
suite.check("id cursor starts at zero", (await q("select public.get_platform_pull($1,'shopify') r", [S1]))[0].r.since_id === 0);
await q("select public.advance_platform_pull_cursor($1,'shopify',5000)", [S1]);
await q("select public.advance_platform_pull_cursor($1,'shopify',4000)", [S1]);
suite.check("id cursor moves forward and never back", (await q("select public.get_platform_pull($1,'shopify') r", [S1]))[0].r.since_id === 5000);
suite.check("negative id cursor refused", /invalid_cursor/.test((await expectError(c, "select public.advance_platform_pull_cursor($1,'shopify',-1)", [S1])) ?? ""));
suite.check("bad status refused", /violates/.test((await expectError(c, "select public.finish_platform_pull($1,'shopify','hacked',null)", [S1])) ?? ""));

await actAs(c, { role: "authenticated", sub: S1 });
const mine = await q("select * from public.list_platform_pull()");
suite.check("a merchant sees only own host and status, no secret", mine.length === 1 && mine[0].host === "shop-a.myshopify.com" && !JSON.stringify(mine).includes(SEALED));
for (const [label, sql] of [["read the table", "select sealed from public.platform_pull"], ["write the table", "update public.platform_pull set host='x.myshopify.com'"], ["save", "select public.save_platform_pull('" + S1 + "','shopify','a.myshopify.com','" + SEALED + "')"], ["get job", "select public.get_platform_pull('" + S1 + "','shopify')"], ["advance id cursor", "select public.advance_platform_pull_cursor('" + S1 + "','shopify',1)"], ["finish", "select public.finish_platform_pull('" + S1 + "','shopify','ok',null)"], ["list due", "select public.list_due_platform_pulls()"]]) {
  suite.check(`a merchant cannot ${label}`, /permission denied/.test((await expectError(c, sql)) ?? ""));
}
await actAs(c, { role: "authenticated", sub: S2 });
suite.check("another merchant sees only theirs", (await q("select host from public.list_platform_pull()")).map((r) => r.host).join() === "shop-b.myshopify.com");
await actAs(c, { role: "authenticated", sub: C1 });
suite.check("a customer sees nothing", (await q("select * from public.list_platform_pull()")).length === 0);
await actAs(c, { role: "anon" });
suite.check("anon cannot call", /permission denied/.test((await expectError(c, "select public.list_platform_pull()")) ?? ""));

await actAs(c, { role: "authenticated", sub: S1 });
await q("select public.remove_platform_connection('shopify')");
await actAs(c, { role: "service_role" });
suite.check("removing the connection removes the pull credentials", (await o.query("select count(*) n from public.platform_pull where seller_id=$1", [S1])).rows[0].n === "0" && (await q("select public.get_platform_pull($1,'shopify') r", [S1]))[0].r === null);
suite.check("the other merchant is untouched", (await o.query("select count(*) n from public.platform_pull where seller_id=$1", [S2])).rows[0].n === "1");
await actAs(c, { role: "owner" });
await o.query("delete from auth.users where id=$1", [S2]);
suite.check("deleting the merchant removes the credentials", (await o.query("select count(*) n from public.platform_pull where seller_id=$1", [S2])).rows[0].n === "0");
await c.end();
suite.finish();
await stopServer();
