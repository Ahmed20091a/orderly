/** Round 9: seller gateway keys, checkout preparation, verified payment recording. Real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("round9");
await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const as = (role, sub) => actAs(c, sub ? { role, sub } : { role });
const n = async (sql, p = []) => Number((await c.query(sql, p)).rows[0].n);
const sealed = "x".repeat(60);

await as("authenticated", IDS.A);
await c.query("select public.set_store('shop-a', true)");
await c.query("insert into public.products (seller_id, name, price) values ($1,'قميص',150)", [IDS.A]);
await as("owner");
const prod = (await o.query("select id from public.products where seller_id=$1", [IDS.A])).rows[0].id;
await o.query("insert into public.store_configs (seller_id, config) values ($1, $2::jsonb) on conflict (seller_id) do update set config = excluded.config", [IDS.A, JSON.stringify({ qtyOffer: { minQty: 2, percent: 10 } })]);
await as("service_role");
const pub = (await c.query("select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null, $3::jsonb) p", [
  JSON.stringify({ name: "منى", phone: "01012345678", address: "شارع 1", notes: "" }),
  JSON.stringify([{ product_id: prod, quantity: 2 }]),
  JSON.stringify({ governorate: "القاهرة", shipping: 40, discount: 30, coupon: null, payment: "cash" }),
])).rows[0].p;

const prep = (id = pub) => expectError(c, "select public.prepare_gateway_checkout($1, 'paymob')", [id]);

await as("authenticated", IDS.A);
let e = await expectError(c, "insert into public.seller_gateways (seller_id, gateway, enabled, mode, fields, sealed) values ($1,'paymob',true,'test','{}',$2)", [IDS.A, sealed]);
suite.check("a seller cannot create a gateway already switched on", /row-level security/.test(e ?? ""), e ?? "");
e = await expectError(c, "insert into public.seller_gateways (seller_id, gateway, mode, fields, sealed) values ($1,'paymob','test',$2,$3)", [IDS.A, JSON.stringify({ integrationId: "1234" }), sealed]);
suite.check("a seller saves own gateway keys", e === null, e ?? "");
e = await expectError(c, "insert into public.seller_gateways (seller_id, gateway, mode, fields, sealed) values ($1,'paymob','test','{}',$2)", [IDS.B, sealed]);
suite.check("a seller cannot write keys for another seller", /row-level security|duplicate/.test(e ?? ""), e ?? "");
e = await expectError(c, "insert into public.seller_gateways (seller_id, gateway, mode, fields, sealed) values ($1,'stripe','test','{}',$2)", [IDS.A, sealed]);
suite.check("only known gateways are accepted", /check|duplicate/.test(e ?? ""), e ?? "");
e = await expectError(c, "select sealed from public.seller_gateways");
suite.check("the sealed keys cannot be read back by the browser role", /permission denied/.test(e ?? ""), e ?? "");
suite.check("the seller can read their own gateway status", (await n("select count(*) n from public.seller_gateways")) === 1);
await as("authenticated", IDS.B);
suite.check("another seller sees none", (await n("select count(*) n from public.seller_gateways")) === 0);
await as("anon");
suite.check("anon cannot read gateways", /permission denied/.test((await expectError(c, "select * from public.seller_gateways")) ?? ""));
suite.check("anon cannot prepare a checkout", /permission denied/.test((await prep()) ?? ""));
suite.check("anon cannot record a payment", /permission denied/.test((await expectError(c, "select public.record_gateway_payment($1,'paymob','a','b',1,true)", [IDS.A])) ?? ""));

await as("service_role");
suite.check("checkout is refused while the gateway is off", /gateway_unavailable/.test((await prep()) ?? ""));
await as("authenticated", IDS.A);
await c.query("update public.seller_gateways set enabled = true where seller_id = $1", [IDS.A]);
await c.query("update public.seller_gateways set sealed = $2 where seller_id = $1", [IDS.A, "y".repeat(60)]);
suite.check("changing the keys switches the gateway off again", (await n("select count(*) n from public.seller_gateways where enabled")) === 0);
await c.query("update public.seller_gateways set enabled = true where seller_id = $1", [IDS.A]);

await as("service_role");
suite.check("bad order id is refused", /invalid_order/.test((await prep("abc")) ?? ""));
const d = (await c.query("select public.prepare_gateway_checkout($1, 'paymob') d", [pub])).rows[0].d;
suite.check("amount comes from the order total (2 x 150 + 40 - 30 = 310)", d.amount_cents === 31000, JSON.stringify(d.amount_cents));

const ref = pub.slice(0, 32);
const rec = async (txn, cents, ok = true, seller = IDS.A, r = ref) => { await o.query("update public.orders set paymob_order_id=$2 where left(public_id,32)=$1 and paymob_order_id is null", [r, 'TPO']); return (await c.query("select public.record_gateway_payment($1,'paymob',$2,$3,$4,$5,'TPO','1234','EGP') r", [seller, r, txn, cents, ok])).rows[0].r; };
await o.query("insert into public.seller_gateways (seller_id, gateway, enabled, mode, fields, sealed) values ($1,'paymob',true,'test',$2,$3)", [IDS.B, JSON.stringify({ integrationId: "1234" }), sealed]);
suite.check("wrong amount does not mark the order paid", (await rec("t1", 100)) === "amount_mismatch");
await as("owner");
suite.check("order still unpaid after mismatch", (await o.query("select payment_status s from public.orders where public_id=$1", [pub])).rows[0].s === "unpaid");
await as("service_role");
suite.check("failed payment is recorded, not paid", (await rec("t2", 31000, false)) === "failed");
suite.check("another seller's id cannot pay this order", (await rec("t3", 31000, true, IDS.B)) === "unknown_order");
suite.check("unknown reference is refused", (await rec("t4", 31000, true, IDS.A, "0".repeat(32))) === "unknown_order");
suite.check("exact amount marks the order paid", (await rec("t5", 31000)) === "paid");
suite.check("the same transaction twice is ignored", (await rec("t5", 31000)) === "duplicate");
await as("owner");
suite.check("order is marked paid", (await o.query("select payment_status s, payment_method m from public.orders where public_id=$1", [pub])).rows[0].s === "paid");
await as("service_role");
suite.check("a paid order cannot start another checkout", /already_paid/.test((await prep()) ?? ""));
await as("authenticated", IDS.A);
suite.check("the seller sees their payment records", (await n("select count(*) n from public.order_payments")) === 3);
await as("authenticated", IDS.B);
suite.check("another seller sees none of them", (await n("select count(*) n from public.order_payments")) === 0);

await c.end();
await o.end();
await stopServer();
suite.finish();
