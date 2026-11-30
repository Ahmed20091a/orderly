/** A suspended merchant is fully frozen: nothing readable or writable except its own seller row. Real PostgreSQL. Strict SQLSTATE where an error is expected. */
import { startServer, stopServer, freshDb, connect, actAs, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("suspended");
await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
await o.query("update public.sellers set status='suspended' where id=$1", [IDS.A]);
await c.query("begin");
await actAs(c, { role: "authenticated", sub: IDS.A, aal: "aal1" });
let n = 0;
const probe = async (label, sql, params = []) => {
  const sp = "p" + n++;
  await c.query("savepoint " + sp);
  let res;
  try { const r = await c.query(sql, params); res = { ok: true, rows: r.rowCount }; }
  catch (e) { res = { ok: false, code: e.code, msg: e.message.slice(0, 80) }; }
  await c.query("rollback to savepoint " + sp);
  console.log(label, JSON.stringify(res));
  return res;
};
await o.query("update public.sellers set status='active' where id=$1", [IDS.A]);
await o.query("insert into public.products(seller_id,name,price,active) values($1,'seed-p',50,true)", [IDS.A]);
await o.query("insert into public.orders(seller_id,public_id,customer_name,customer_phone,customer_address,total,status,payment_status) values($1,repeat('7',48),'Seed Name','01000000000','Seed address 12',100,'new','unpaid')", [IDS.A]);
const P = (r) => JSON.stringify(r);
const act = async (status) => {
  await c.query("rollback");
  await o.query("update public.sellers set status=$2 where id=$1", [IDS.A, status]);
  await c.query("begin");
  await actAs(c, { role: "authenticated", sub: IDS.A, aal: "aal1" });
};
// control first: the same statements do touch rows while the merchant is active, so 0 rows later means "cut off"
await act("active");
let r = await probe("active: insert product", "insert into products(seller_id,name,price) values($1,'x',5)", [IDS.A]);
suite.check("control: active merchant can insert a product", r.ok && r.rows === 1, P(r));
r = await probe("active: update product", "update products set price=9 where seller_id=$1", [IDS.A]);
suite.check("control: active merchant can update own products", r.ok && r.rows >= 1, P(r));
r = await probe("active: read own orders", "select 1 from orders where seller_id=$1", [IDS.A]);
const ownOrders = r.rows;
suite.check("control: active merchant reads own orders", r.ok && r.rows >= 1, P(r));
// the same RPCs work for an active merchant (controls), so the refusals below are the freeze and nothing else
r = await probe("active: set_store", "select public.set_store('shop-zzz', true)", []);
suite.check("control: active merchant can call set_store", r.ok, P(r));
r = await probe("active: save_source_step", "select public.save_source_step('shopify', 1, false, false)", []);
suite.check("control: active merchant can call save_source_step", r.ok, P(r));
await act("suspended");
r = await probe("suspended: insert product", "insert into products(seller_id,name,price) values($1,'x',5)", [IDS.A]);
suite.check("suspended merchant cannot insert a product (42501)", !r.ok && r.code === "42501", P(r));
r = await probe("suspended: update product", "update products set price=9 where seller_id=$1", [IDS.A]);
suite.check("suspended merchant updates 0 products", r.ok && r.rows === 0, P(r));
r = await probe("suspended: delete product", "delete from products where seller_id=$1", [IDS.A]);
suite.check("suspended merchant deletes 0 products", r.ok && r.rows === 0, P(r));
r = await probe("suspended: update order", "update orders set status='confirmed' where seller_id=$1", [IDS.A]);
suite.check("suspended merchant updates 0 orders", r.ok && r.rows === 0, P(r));
r = await probe("suspended: delete order", "delete from orders where seller_id=$1", [IDS.A]);
suite.check("suspended merchant deletes 0 orders", r.ok && r.rows === 0, P(r));
r = await probe("suspended: read orders", "select 1 from orders where seller_id=$1", [IDS.A]);
suite.check(`suspended merchant reads 0 orders (active read ${ownOrders})`, r.ok && r.rows === 0, P(r));
r = await probe("suspended: read order_items", "select 1 from order_items", []);
suite.check("suspended merchant reads 0 order items", r.ok && r.rows === 0, P(r));
r = await probe("suspended: read gateways", "select 1 from seller_gateways", []);
suite.check("suspended merchant reads 0 gateways", r.ok && r.rows === 0, P(r));
r = await probe("suspended: insert gateway", "insert into seller_gateways(seller_id,gateway,sealed,fields,mode,enabled) values($1,'kashier','x-0123456789-0123456789-xx','{}','test',false)", [IDS.A]);
suite.check("suspended merchant cannot save a gateway (42501)", !r.ok && r.code === "42501", P(r));
r = await probe("suspended: update own profile", "update sellers set store_name='Renamed' where id=$1", [IDS.A]);
suite.check("suspended merchant cannot edit its profile (0 rows)", r.ok && r.rows === 0, P(r));
r = await probe("suspended: read own seller row", "select status from sellers where id=$1", [IDS.A]);
suite.check("suspended merchant can still read its own seller row (so the app can say why)", r.ok && r.rows === 1, P(r));
for (const [label, sql] of [
  ["set_store", "select public.set_store('shop-zzz', true)"],
  ["save_source_step", "select public.save_source_step('shopify', 1, false, false)"],
  ["request_platform", "select public.request_platform('Some Platform')"],
  ["remove_platform_connection", "select public.remove_platform_connection('shopify')"],
  ["list_platform_connections", "select * from public.list_platform_connections()"],
  ["list_platform_pull", "select * from public.list_platform_pull()"],
  ["review_order", "select public.review_order('00000000-0000-4000-8000-000000000000'::uuid, 'accept')"],
]) {
  r = await probe("suspended: " + label, sql, []);
  const listing = label.startsWith("list_");
  suite.check(`suspended: ${label} ${listing ? "returns nothing" : "raises seller_suspended (P0001)"}`, listing ? r.ok && r.rows === 0 : !r.ok && r.code === "P0001" && /seller_suspended/.test(r.msg), P(r));
}
r = await probe("suspended: self-reactivate", "update sellers set status='active' where id=$1", [IDS.A]);
suite.check("suspended merchant cannot reactivate itself (42501)", !r.ok && r.code === "42501", P(r));
// reactivation restores everything at once
await act("active");
r = await probe("reactivated: read own orders", "select 1 from orders where seller_id=$1", [IDS.A]);
suite.check("after reactivation the merchant reads its orders again", r.ok && r.rows === ownOrders, P(r));
r = await probe("reactivated: update product", "update products set price=9 where seller_id=$1", [IDS.A]);
suite.check("after reactivation the merchant edits products again", r.ok && r.rows >= 1, P(r));
await c.query("rollback");
await c.end();
await o.end();
await stopServer();
suite.finish();
