/** A suspended merchant: what can the signed-in role still do? Real PostgreSQL. Strict SQLSTATE where an error is expected. */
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
await act("suspended");
r = await probe("suspended: insert product", "insert into products(seller_id,name,price) values($1,'x',5)", [IDS.A]);
suite.check("suspended merchant cannot insert a product (42501)", !r.ok && r.code === "42501", P(r));
r = await probe("suspended: update product", "update products set price=9 where seller_id=$1", [IDS.A]);
suite.check("POLICY (current behaviour): suspended merchant can still edit existing products", r.ok && r.rows === 1, P(r));
r = await probe("suspended: update order", "update orders set status='confirmed' where seller_id=$1", [IDS.A]);
suite.check("POLICY (current behaviour): suspended merchant can still update existing orders", r.ok && r.rows === 1, P(r));
r = await probe("suspended: read orders", "select 1 from orders where seller_id=$1", [IDS.A]);
suite.check(`POLICY (current behaviour): suspended merchant can still read own orders (active read ${ownOrders})`, r.ok && r.rows === ownOrders, P(r));
r = await probe("suspended: self-reactivate", "update sellers set status='active' where id=$1", [IDS.A]);
suite.check("suspended merchant cannot reactivate itself (42501)", !r.ok && r.code === "42501", P(r));
await c.query("rollback");
await c.end();
await stopServer();
