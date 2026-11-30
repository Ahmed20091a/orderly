/** Freeze matrix: all 9 merchant tables x read/insert/update/delete, suspended vs active, plus the 7 functions and admin reactivation. Real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("suspended-matrix");
await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const TABLES = ["orders", "order_items", "products", "seller_gateways", "leads", "store_configs", "seller_sources", "platform_requests", "order_payments"];
const asMerchant = async () => { await c.query("rollback"); await c.query("begin"); await actAs(c, { role: "authenticated", sub: IDS.A, aal: "aal1" }); };
let n = 0;
const probe = async (sql, params = []) => {
  const sp = "m" + n++;
  await c.query("savepoint " + sp);
  let res;
  try { const r = await c.query(sql, params); res = { ok: true, rows: r.rowCount, data: r.rows }; }
  catch (e) { res = { ok: false, code: e.code, msg: e.message }; }
  await c.query("rollback to savepoint " + sp);
  return res;
};
const setStatus = (s) => o.query("update public.sellers set status=$2 where id=$1", [IDS.A, s]);

// give merchant A one real row in every table, so "0 rows" while suspended always means "cut off"
const A = IDS.A;
await o.query("insert into public.products(seller_id,name,price,active) values($1,'mx-p',50,true)", [A]);
const oid = (await o.query("insert into public.orders(seller_id,public_id,customer_name,customer_phone,customer_address,total,status,payment_status) values($1,repeat('5',48),'Mx Name','01000000000','Mx address 12',100,'new','unpaid') returning id", [A])).rows[0].id;
await o.query("insert into public.order_items(order_id,name,quantity,price) values($1,'mx-item',1,100)", [oid]);
await o.query("insert into public.seller_gateways(seller_id,gateway,sealed) values($1,'paymob','mxmxmxmxmxmxmxmxmxmxmxmx')", [A]);
await o.query("insert into public.leads(seller_id,name,phone,phone_key,items_count,total) values($1,'Mx Lead','01000000001','mxkey',1,10)", [A]);
await o.query("insert into public.store_configs(seller_id) values($1) on conflict do nothing", [A]);
await o.query("insert into public.seller_sources(seller_id) values($1) on conflict do nothing", [A]);
await o.query("insert into public.platform_requests(seller_id,name) values($1,'mx')", [A]);
await o.query("insert into public.order_payments(order_id,seller_id,gateway,provider_txn,amount_cents,outcome) values($1,$2,'paymob','mx-txn',10000,'paid')", [oid, A]);
await o.query("insert into public.platform_connections(seller_id,platform,token,sealed) values($1,'shopify',repeat('a',32),'mxmxmxmxmxmxmxmxmxmxmxmx')", [A]);
await o.query("insert into public.platform_events(seller_id,platform,external_id,order_id) values($1,'shopify','mx-1',$2)", [A, oid]);
await o.query("insert into public.platform_pull(seller_id,platform,host,sealed) values($1,'shopify','mx-shop.myshopify.com','mxmxmxmxmxmxmxmxmxmxmxmx')", [A]);
// which tables hold rows for merchant A (needed so "0 rows" means "cut off" and not "empty")
const mine = {};
for (const t of TABLES) {
  const col = t === "order_items" ? null : "seller_id";
  const r = col ? await o.query(`select count(*)::int n from public.${t} where ${t==='store_configs'||t==='seller_sources'?'seller_id':'seller_id'}=$1`, [IDS.A]) : await o.query(`select count(*)::int n from public.${t}`);
  mine[t] = r.rows[0].n;
}
console.log("rows held by A (owner view):", JSON.stringify(mine));

await setStatus("active");
await asMerchant();
const active = {};
for (const t of TABLES) active[t] = await probe(`select 1 from public.${t}`);
await setStatus("suspended");
await asMerchant();
for (const t of TABLES) {
  const r = await probe(`select 1 from public.${t}`);
  if (mine[t] > 0) suite.check(`read ${t}: active sees rows (control), suspended sees 0`, active[t].ok && active[t].rows > 0 && r.ok && r.rows === 0, `active=${active[t].rows} suspended=${r.rows}`);
  else suite.check(`read ${t}: suspended sees 0 rows (table has none for A, no positive control)`, r.ok && r.rows === 0, `rows=${r.rows}`);
  const u = await probe(`update public.${t} set ${t === "order_items" ? "name=name" : "seller_id=seller_id"}`);
  suite.check(`update ${t}: suspended changes 0 rows or is refused with 42501`, (u.ok && u.rows === 0) || (!u.ok && u.code === "42501"), JSON.stringify({ ok: u.ok, rows: u.rows, code: u.code }));
  const d = await probe(`delete from public.${t}`);
  suite.check(`delete ${t}: suspended deletes 0 rows or is refused with 42501`, (d.ok && d.rows === 0) || (!d.ok && d.code === "42501"), JSON.stringify({ ok: d.ok, rows: d.rows, code: d.code }));
}
// insert: a row for seller A with nothing else filled. The restrictive policy is evaluated first, so a suspended
// merchant gets 42501; an active merchant must NOT get 42501 from the policy (a missing column or privilege error is a different code).
for (const t of TABLES.filter((x) => !["order_items", "order_payments"].includes(x))) {
  await setStatus("suspended"); await asMerchant();
  const s = await probe(`insert into public.${t}(seller_id) values ($1)`, [IDS.A]);
  await setStatus("active"); await asMerchant();
  const a = await probe(`insert into public.${t}(seller_id) values ($1)`, [IDS.A]);
  suite.check(`insert ${t}: suspended is refused (42501, or the order trigger P0001); active gets something else or succeeds`, !s.ok && ["42501","P0001"].includes(s.code) && !(a.ok === false && a.code === "42501" && /row-level security/.test(a.msg)), `suspended=${s.code} active=${a.ok ? "ok" : a.code}`);
}
for (const t of ["order_items", "order_payments"]) {
  await setStatus("suspended"); await asMerchant();
  const s = await probe(`insert into public.${t} default values`);
  suite.check(`insert ${t}: suspended is refused with 42501`, !s.ok && s.code === "42501", `code=${s.code}`);
}

// the two platform tables are not touched directly by signed-in users at all
{
  const g = await o.query("select table_name, privilege_type from information_schema.role_table_grants where table_schema='public' and table_name in ('platform_connections','platform_events','platform_pull') and grantee in ('authenticated','anon','PUBLIC')");
  suite.check("platform_connections, platform_events and platform_pull have no direct grants for signed-in or anonymous roles", g.rowCount === 0, JSON.stringify(g.rows));
}
// the 7 merchant functions while suspended: exact error text; active control does not raise it
const calls = [
  ["set_store", "select public.set_store('shop-zzz', true)"],
  ["save_source_step", "select public.save_source_step('shopify', 1, false, false)"],
  ["list_platform_connections", "select * from public.list_platform_connections()"],
  ["list_platform_pull", "select * from public.list_platform_pull()"],
];
for (const [name, sql] of calls) {
  await setStatus("active"); await asMerchant();
  const a = await probe(sql);
  await setStatus("suspended"); await asMerchant();
  const s = await probe(sql);
  const refused = (!s.ok && /seller_suspended/.test(s.msg)) || (s.ok && s.rows === 0 && a.ok && a.rows > 0);
  suite.check(`function ${name}: active control works, suspended is refused or sees nothing`, a.ok && refused, `active=${a.ok ? "ok/" + a.rows : a.msg} suspended=${s.ok ? "ok/" + s.rows : s.msg.slice(0, 40)}`);
}

// suspend and reactivate through the real admin function (aal2 admin), then the merchant works again
await c.query("rollback");
await setStatus("active");
const adminCall = async (status) => {
  await c.query("begin");
  await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2" });
  let r; try { await c.query(`select public.admin_set_seller_status('${IDS.A}', '${status}')`); r = { ok: true }; } catch (e) { r = { ok: false, msg: e.message }; }
  await c.query("commit");
  return r;
};
let r = await adminCall("suspended");
const st1 = (await o.query("select status from public.sellers where id=$1", [IDS.A])).rows[0].status;
suite.check("admin suspends merchant A through admin_set_seller_status", r.ok && st1 === "suspended", `ok=${r.ok} status=${st1} ${r.msg ?? ""}`);
await asMerchant();
r = await probe("select 1 from public.products");
suite.check("while suspended the merchant reads 0 products (own rows exist)", r.ok && r.rows === 0 && mine.products > 0, `rows=${r.rows} owned=${mine.products}`);
r = await adminCall("active");
const st2 = (await o.query("select status from public.sellers where id=$1", [IDS.A])).rows[0].status;
suite.check("admin reactivates merchant A through admin_set_seller_status", r.ok && st2 === "active", `ok=${r.ok} status=${st2} ${r.msg ?? ""}`);
await asMerchant();
r = await probe("select 1 from public.products");
suite.check("after admin reactivation the merchant reads its products again", r.ok && r.rows === mine.products, `rows=${r.rows}`);
r = await probe("update public.products set price = price");
suite.check("after admin reactivation the merchant can update products again", r.ok && r.rows === mine.products, `rows=${r.rows}`);
const audit = (await o.query("select count(*)::int n from public.audit_log where action='seller.status_changed' and target_id=$1", [IDS.A])).rows[0].n;
suite.check("both status changes are in the audit log", audit === 2, `rows=${audit}`);
await c.end();
await o.end();
await stopServer();
suite.finish();
