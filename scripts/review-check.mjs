/** Fixes from the database review: total grant, quota-safe deletes, pending storefront items, search_path. Real PostgreSQL, throw-away database. */
import { startServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("review");
await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const asA = () => actAs(c, { role: "authenticated", sub: IDS.A });
const asService = () => actAs(c, { role: "service_role" });
const asOwner = () => actAs(c, { role: "owner" });
const n = async (sql, p = []) => Number((await o.query(sql, p)).rows[0].n);

await asA();
await c.query("select public.set_store('shop-a', true)");
await c.query("insert into public.products (seller_id, name, price) values ($1,'قميص',150)", [IDS.A]);
await asOwner();
const shirt = (await o.query("select id from public.products where seller_id=$1", [IDS.A])).rows[0].id;
const lines = JSON.stringify([{ product_id: shirt, quantity: 1 }]);
const cust = (phone) => JSON.stringify({ name: "منى", phone, address: "شارع 1", notes: "" });
const pr = JSON.stringify({ governorate: "القاهرة", shipping: 0, discount: 0, payment: "cash" });
const place = async (phone) => {
  await asService();
  await c.query("select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null, $3::jsonb, null)", [cust(phone), lines, pr]);
  await asOwner();
  return (await o.query("select id from public.orders where customer_phone=$1", [phone])).rows[0].id;
};

// total is no longer writable by the seller
const p1 = await place("01011110001");
await asA();
let e = await expectError(c, "update public.orders set total = 1 where id=$1", [p1]);
suite.check("seller cannot patch orders.total directly", /permission denied/.test(e ?? ""), e ?? "");
e = await expectError(c, "update public.orders set customer_name = 'منى علي' where id=$1", [p1]);
suite.check("other order columns are still editable", e === null, e ?? "");

// pending storefront order: items locked, delete allowed
e = await expectError(c, "update public.order_items set price = 1 where order_id=$1", [p1]);
suite.check("items of a pending storefront order cannot be edited", /order_pending_review/.test(e ?? ""), e ?? "");
e = await expectError(c, "delete from public.order_items where order_id=$1", [p1]);
suite.check("items of a pending storefront order cannot be deleted directly", /order_pending_review/.test(e ?? ""), e ?? "");
e = await expectError(c, "delete from public.orders where id=$1", [p1]);
suite.check("a pending order itself can be deleted (items go with it)", e === null && (await n("select count(*) n from public.order_items where order_id=$1", [p1])) === 0, e ?? "");

// accepted order: items editable, delete blocked this month, cancel then delete works
const p2 = await place("01011110002");
await asA();
await c.query("select public.review_order($1,'accept')", [p2]);
e = await expectError(c, "update public.order_items set quantity = 2 where order_id=$1", [p2]);
suite.check("items of an accepted order stay editable", e === null, e ?? "");
suite.check("total follows the item edit (300)", Number((await c.query("select total from public.orders where id=$1", [p2])).rows[0].total) === 300);
e = await expectError(c, "delete from public.orders where id=$1", [p2]);
suite.check("an accepted order counted this month cannot be deleted", /order_counted_this_month/.test(e ?? ""), e ?? "");
await c.query("update public.orders set status='cancelled' where id=$1", [p2]);
e = await expectError(c, "delete from public.orders where id=$1", [p2]);
suite.check("after cancelling, the order can be deleted", e === null, e ?? "");

// old accepted order (previous month) can be deleted; account deletion cascades through the guard
const p3 = await place("01011110003");
await asA();
await c.query("select public.review_order($1,'accept')", [p3]);
await asOwner();
await o.query("alter table public.orders disable trigger user", []).catch(() => {});
await o.query("update public.orders set created_at = now() - interval '45 days' where id=$1", [p3]);
await o.query("alter table public.orders enable trigger user", []).catch(() => {});
await asA();
e = await expectError(c, "delete from public.orders where id=$1", [p3]);
suite.check("an accepted order from a previous month can be deleted", e === null, e ?? "");
const p4 = await place("01011110004");
await asA();
await c.query("select public.review_order($1,'accept')", [p4]);
await asOwner();
e = await expectError(c, "delete from auth.users where id=$1", [IDS.A]);
suite.check("deleting the seller account still removes its orders (cascade passes the guard)", e === null && (await n("select count(*) n from public.orders where seller_id=$1", [IDS.A])) === 0, e ?? "");

// search_path
const bad = await n(`select count(*) n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
  where s.nspname='public' and p.prosecdef and p.proname in ('is_admin','free_plan_limit','admin_set_seller_status','recalculate_order_total','assert_admin_aal2')
  and coalesce(p.proconfig::text,'') not like '%pg_temp%'`);
suite.check("the five security-definer functions now have pg_temp in search_path", bad === 0, String(bad));
await asService();
const ex = async (m) => (await c.query("select public.account_exists_by_email($1) e", [m])).rows[0].e;
suite.check("known address exists", (await ex("admin@shop.test")) === true);
suite.check("unknown address does not exist", (await ex("nobody@shop.test")) === false);
await asA();
e = await expectError(c, "select public.account_exists_by_email('admin@shop.test')");
suite.check("signed-in users cannot call account_exists_by_email", /permission denied/.test(e ?? ""), e ?? "");
// retention: old leads are removed by the daily job, recent ones stay
await asOwner();
const lead = (await o.query("select id from public.sellers limit 1")).rows[0].id;
await o.query("insert into public.leads (seller_id, name, phone, phone_key, items_count, total) values ($1,'قديم','01055550001','01055550001',1,10),($1,'جديد','01055550002','01055550002',1,10)", [lead]);
await o.query("update public.leads set created_at = now() - interval '120 days' where phone_key='01055550001'");
await asService();
const dg = (await c.query("select public.daily_digest() d")).rows[0].d;
await asOwner();
suite.check("daily job still returns the digest", dg && typeof dg.total_orders === "number");
suite.check("a lead older than 90 days is removed, a recent one stays", (await n("select count(*) n from public.leads where phone_key='01055550001'")) === 0 && (await n("select count(*) n from public.leads where phone_key='01055550002'")) === 1);
suite.finish();
process.exit(process.exitCode ?? 0);
