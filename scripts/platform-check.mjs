/** Platform connections (0031) on real PostgreSQL: ownership, secrecy, duplicates, limits, input checks. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite } from "./lib/pg-harness.mjs";
const suite = createSuite("platform");
await startServer();
const db = await freshDb(); const o = db.owner;
const S1 = "97777777-0000-4000-8000-000000000001", S2 = "97777777-0000-4000-8000-000000000002", C1 = "97777777-0000-4000-8000-000000000003";
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values
 ($1,'p1@x.test',now(),'{"store_name":"متجر أول"}'),($2,'p2@x.test',now(),'{"store_name":"متجر ثان"}'),($3,'pc@x.test',now(),'{"account_type":"customer","full_name":"عميل"}')`, [S1, S2, C1]);
const c = await connect(db.url);
const q = async (sql, p = []) => (await c.query(sql, p)).rows;
const T1 = "a".repeat(32), T2 = "b".repeat(32);
const SEALED = "x".repeat(60);
const cust = JSON.stringify({ name: "منى", phone: "01012345678", address: "شارع 1" });
const items = JSON.stringify([{ name: "قميص", quantity: 2, price: 150 }]);
const ing = async (tok, plat, ext, cu = cust, it = items, ship = 30, disc = 0) =>
  (await q("select public.ingest_platform_order($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7) r", [tok, plat, ext, cu, it, ship, disc]))[0].r;

await actAs(c, { role: "service_role" });
await q("select public.save_platform_connection($1,'shopify',$2,$3)", [S1, T1, SEALED]);
await q("select public.save_platform_connection($1,'woocommerce',$2,$3)", [S2, T2, SEALED]);
suite.check("a customer account cannot get a connection", /bad_input/.test((await expectError(c, "select public.save_platform_connection($1,'shopify',$2,$3)", [C1, "c".repeat(32), SEALED])) ?? ""));
suite.check("unknown platform refused", /violates|bad_input/.test((await expectError(c, "select public.save_platform_connection($1,'evil',$2,$3)", [S1, "d".repeat(32), SEALED])) ?? ""));
suite.check("token must be 32 hex characters", /violates|bad_input/.test((await expectError(c, "select public.save_platform_connection($1,'easyorders',$2,$3)", [S1, "short", SEALED])) ?? ""));
suite.check("the secret lookup returns seller and sealed blob", (await q("select public.get_platform_connection($1,'shopify') r", [T1]))[0].r?.seller_id === S1);
suite.check("wrong platform for a token finds nothing", (await q("select public.get_platform_connection($1,'woocommerce') r", [T1]))[0].r === null);

suite.check("a valid order is created", (await ing(T1, "shopify", "1001")) === "created");
const row = (await o.query("select o.total, o.source, o.review_status, o.status, o.seller_id from public.orders o order by created_at desc limit 1")).rows[0];
suite.check("total = items + delivery (300 + 30)", Number(row.total) === 330 && row.seller_id === S1 && row.review_status === "accepted", JSON.stringify(row));
suite.check("same platform order id again is a duplicate, not a second order", (await ing(T1, "shopify", "1001")) === "duplicate" && Number((await o.query("select count(*) n from public.orders")).rows[0].n) === 1);
suite.check("the same id on another store is a separate order", (await ing(T2, "woocommerce", "1001")) === "created");
suite.check("unknown token is refused", (await ing("e".repeat(32), "shopify", "5")) === "unknown");
suite.check("token of another platform is refused", (await ing(T1, "woocommerce", "6")) === "unknown");
suite.check("bad phone refused", (await ing(T1, "shopify", "7", JSON.stringify({ name: "x y", phone: "abc", address: "" }))) === "invalid");
suite.check("fractional quantity refused", (await ing(T1, "shopify", "8", cust, JSON.stringify([{ name: "a", quantity: 1.5, price: 10 }]))) === "invalid");
suite.check("negative price refused", (await ing(T1, "shopify", "9", cust, JSON.stringify([{ name: "a", quantity: 1, price: -5 }]))) === "invalid");
suite.check("discount above the items refused", (await ing(T1, "shopify", "10", cust, items, 0, 301)) === "invalid");
suite.check("empty item list refused", (await ing(T1, "shopify", "11", cust, "[]")) === "invalid");
// 0121 deliberately raised the ingest cap from 20 to 50 lines (Shopify pages carry up to 50)
suite.check("a 21-line order is accepted (0121 raised the cap to 50)", (await ing(T1, "shopify", "12", cust, JSON.stringify(Array.from({ length: 21 }, () => ({ name: "a", quantity: 1, price: 1 }))))) === "created");
suite.check("too many items refused (51+ lines)", (await ing(T1, "shopify", "13", cust, JSON.stringify(Array.from({ length: 51 }, () => ({ name: "a", quantity: 1, price: 1 }))))) === "invalid");
suite.check("rejected orders leave no trace", Number((await o.query("select count(*) n from public.platform_events where seller_id=$1", [S1])).rows[0].n) === 2);

await actAs(c, { role: "authenticated", sub: S1 });
suite.check("a seller lists only their own connection, without the secret", (await q("select * from public.list_platform_connections()")).length === 1 && !JSON.stringify(await q("select * from public.list_platform_connections()")).includes(SEALED));
suite.check("a seller cannot read the table", /permission denied/.test((await expectError(c, "select sealed from public.platform_connections")) ?? ""));
suite.check("a seller cannot write the table", /permission denied/.test((await expectError(c, "update public.platform_connections set enabled=false")) ?? ""));
suite.check("a seller cannot call ingest", /permission denied/.test((await expectError(c, "select public.ingest_platform_order('a','shopify','1','{}','[]',0,0)")) ?? ""));
suite.check("a seller cannot call the secret lookup", /permission denied/.test((await expectError(c, "select public.get_platform_connection($1,'shopify')", [T1])) ?? ""));
suite.check("a seller cannot save with a chosen token", /permission denied/.test((await expectError(c, "select public.save_platform_connection($1,'shopify',$2,$3)", [S1, T1, SEALED])) ?? ""));
await actAs(c, { role: "authenticated", sub: S2 });
suite.check("another seller sees only their own", (await q("select platform from public.list_platform_connections()")).map((r) => r.platform).join() === "woocommerce");
await q("select public.remove_platform_connection('shopify')");
suite.check("removing a platform you do not have changes nothing for others", (await o.query("select count(*) n from public.platform_connections")).rows[0].n === "2");
await actAs(c, { role: "authenticated", sub: C1 });
suite.check("a customer cannot remove or list", /not_a_seller/.test((await expectError(c, "select public.remove_platform_connection('shopify')")) ?? "") && (await q("select * from public.list_platform_connections()")).length === 0);
await actAs(c, { role: "anon" });
suite.check("anon cannot call anything", /permission denied/.test((await expectError(c, "select public.list_platform_connections()")) ?? ""));

await actAs(c, { role: "service_role" });
await o.query("insert into public.platform_events (seller_id, platform, external_id) select $1, 'shopify', 'bulk' || g from generate_series(1, 298) g", [S2]);
suite.check("order 300 of the day is accepted", (await ing(T2, "woocommerce", "2001")) === "created");
suite.check("order 301 of the day is refused: limit", (await ing(T2, "woocommerce", "2002")) === "limit");
await actAs(c, { role: "authenticated", sub: S1 });
await q("select public.remove_platform_connection('shopify')");
await actAs(c, { role: "service_role" });
suite.check("after removal the token no longer works", (await ing(T1, "shopify", "3001")) === "unknown");
// parallel duplicates
const cl = await Promise.all(Array.from({ length: 6 }, async () => { const x = await connect(db.url); await actAs(x, { role: "service_role" }); return x; }));
await o.query("delete from public.platform_events where seller_id=$1", [S2]);
const res = await Promise.all(cl.map(async (x) => (await x.query("select public.ingest_platform_order($1,'woocommerce','par-1',$2::jsonb,$3::jsonb,0,0) r", [T2, cust, items])).rows[0].r));
suite.check("6 parallel deliveries of one order make exactly one order", res.filter((r) => r === "created").length === 1 && res.filter((r) => r === "duplicate").length === 5, JSON.stringify(res));
await Promise.all(cl.map((x) => x.end()));
await actAs(c, { role: "owner" });
await o.query("delete from auth.users where id=$1", [S2]);
suite.check("deleting the merchant removes its connections and events", (await o.query("select count(*) n from public.platform_connections where seller_id=$1", [S2])).rows[0].n === "0" && (await o.query("select count(*) n from public.platform_events where seller_id=$1", [S2])).rows[0].n === "0");
await c.end();
suite.finish();
await stopServer();
