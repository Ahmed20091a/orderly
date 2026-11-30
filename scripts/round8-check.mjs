/** Round 8: store pricing settings, priced storefront orders, abandoned checkouts. Real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("round8");
await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const asA = () => actAs(c, { role: "authenticated", sub: IDS.A });
const asB = () => actAs(c, { role: "authenticated", sub: IDS.B });
const asService = () => actAs(c, { role: "service_role" });
const asAnon = () => actAs(c, { role: "anon" });
const asOwner = () => actAs(c, { role: "owner" });
const n = async (sql, p = []) => Number((await c.query(sql, p)).rows[0].n);

await asA();
await c.query("select public.set_store('shop-a', true)");
await c.query("insert into public.products (seller_id, name, price) values ($1,'قميص',150),($1,'حذاء',300.5)", [IDS.A]);
await asOwner();
const prods = (await o.query("select id, name from public.products where seller_id=$1", [IDS.A])).rows;
const shirt = prods.find((r) => r.name === "قميص").id;
const shoes = prods.find((r) => r.name === "حذاء").id;
const cust = { name: "منى", phone: "01012345678", address: "شارع 1", notes: "" };
const lines = (arr) => JSON.stringify(arr.map(([p, q]) => ({ product_id: p, quantity: q })));

// ---- store_configs
await asA();
let e = await expectError(c, "insert into public.store_configs (seller_id, config) values ($1, $2)", [IDS.A, JSON.stringify({ defaultFee: 50 })]);
suite.check("seller saves own store config", e === null, e ?? "");
e = await expectError(c, "insert into public.store_configs (seller_id, config) values ($1, '{}')", [IDS.B]);
suite.check("seller cannot write a config for another seller", /row-level security/.test(e ?? ""), e ?? "");
e = await expectError(c, "update public.store_configs set config = $1 where seller_id = $2", [JSON.stringify({ defaultFee: 70 }), IDS.A]);
suite.check("seller updates own config", e === null && (await n("select count(*) n from public.store_configs where config->>'defaultFee' = '70'")) === 1);
e = await expectError(c, "update public.store_configs set seller_id = $1 where seller_id = $2", [IDS.B, IDS.A]);
suite.check("seller cannot move a config to another seller (column grants)", /permission denied/.test(e ?? ""), e ?? "");
e = await expectError(c, "update public.store_configs set config = '[]'::jsonb where seller_id = $1", [IDS.A]);
suite.check("config must be a JSON object", /check/.test(e ?? ""), e ?? "");
e = await expectError(c, "update public.store_configs set config = $1 where seller_id = $2", [JSON.stringify({ x: "y".repeat(21000) }), IDS.A]);
suite.check("config size is capped", /check/.test(e ?? ""), e ?? "");
await asB();
suite.check("seller B cannot read seller A config", (await n("select count(*) n from public.store_configs")) === 0);
await asAnon();
suite.check("anon cannot read store configs", /permission denied/.test((await expectError(c, "select * from public.store_configs")) ?? ""));

// ---- quote data (service only)
await asService();
const q = (await c.query("select public.get_quote_data('shop-a') d")).rows[0].d;
suite.check("quote data has config and product prices", q.config.defaultFee === 70 && q.products.length === 2 && q.products.every((p) => p.id && p.price !== undefined));
suite.check("quote data carries no seller contact or email", !/a@shop\.test|phone/.test(JSON.stringify(q)));
suite.check("unknown store gives null", (await c.query("select public.get_quote_data('nope-store') d")).rows[0].d === null);
await asAnon();
suite.check("anon cannot call get_quote_data", /permission denied/.test((await expectError(c, "select public.get_quote_data('shop-a')")) ?? ""));
await asA();
suite.check("a seller cannot call get_quote_data", /permission denied/.test((await expectError(c, "select public.get_quote_data('shop-a')")) ?? ""));

// ---- priced orders
await o.query("insert into public.store_configs (seller_id, config) values ($1, $2::jsonb) on conflict (seller_id) do update set config = excluded.config", [IDS.A, JSON.stringify({ coupons: [{ code: "SAVE", kind: "fixed", value: 30.05, minSubtotal: 0, active: true, maxUses: 0, perPhone: 0, expiresAt: "" }] })]);
await asService();
const submit = (cu, ln, pr) => expectError(c, "select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null, $3::jsonb)", [JSON.stringify(cu), ln, pr === null ? null : JSON.stringify(pr)]);
e = await submit(cust, lines([[shirt, 2], [shoes, 1]]), { governorate: "القاهرة", shipping: 60, discount: 30.05, coupon: "SAVE", payment: "instapay" });
suite.check("priced order is accepted", e === null, e ?? "");
await asOwner();
let row = (await o.query("select total, shipping_fee, discount, coupon_code, governorate, payment_method from public.orders where seller_id=$1 and source='storefront' order by created_at desc limit 1", [IDS.A])).rows[0];
suite.check("total = items + delivery - discount (600.50 + 60 - 30.05 = 630.45)", Number(row.total) === 630.45, JSON.stringify(row));
suite.check("order stores governorate, coupon and payment method", row.governorate === "القاهرة" && row.coupon_code === "SAVE" && row.payment_method === "instapay");
await asOwner();
const savedCfg = (await o.query("select config from public.store_configs where seller_id=$1", [IDS.A])).rows[0].config;
await o.query("update public.store_configs set config = '{\"defaultFee\": 40}'::jsonb where seller_id=$1", [IDS.A]);
await asService();
e = await submit({ ...cust, phone: "01012345679" }, lines([[shirt, 1]]), null);
await asOwner();
suite.check("without pricing, a store that charges delivery refuses the order (policy since 0038)", /invalid_pricing/.test(e ?? "") && (await n("select count(*) n from public.orders where customer_phone='01012345679'")) === 0, e ?? "");
await o.query("update public.store_configs set config = '{\"fees\": {\"القاهرة\": 25}}'::jsonb where seller_id=$1", [IDS.A]);
await asService();
e = await submit({ ...cust, phone: "01012345679" }, lines([[shirt, 1]]), null);
suite.check("a per-governorate fee also blocks a call without pricing", /invalid_pricing/.test(e ?? ""), e ?? "");
// a store with no delivery fees may still be called without pricing, and the total is just the items
await asOwner();
await o.query("update public.store_configs set config = '{}'::jsonb where seller_id=$1", [IDS.A]);
await asService();
e = await submit({ ...cust, phone: "01012345679" }, lines([[shirt, 1]]), null);
await asOwner();
row = (await o.query("select total, shipping_fee, discount from public.orders where seller_id=$1 and customer_phone='01012345679'", [IDS.A])).rows[0];
suite.check("without pricing, a store with no delivery fee keeps the old behaviour (total = items)", e === null && Number(row.total) === 150 && Number(row.shipping_fee) === 0);
await o.query("update public.store_configs set config = $2::jsonb where seller_id=$1", [IDS.A, JSON.stringify(savedCfg)]);
await asService();
const bad = [
  ["shipping above 5000", { shipping: 5001, discount: 0 }],
  ["negative shipping", { shipping: -1, discount: 0 }],
  ["discount above items", { shipping: 0, discount: 151 }],
  ["negative discount", { shipping: 0, discount: -5 }],
  ["three decimals", { shipping: 0.001, discount: 0 }],
  ["unknown payment method", { shipping: 0, discount: 0, payment: "paymob" }],
  ["missing numbers", { governorate: "القاهرة" }],
  ["long coupon", { shipping: 0, discount: 0, coupon: "x".repeat(41) }],
  ["pricing not an object", [1]],
];
let i = 0;
for (const [title, pr] of bad) {
  e = await submit({ ...cust, phone: `0102000000${i++}` }, lines([[shirt, 1]]), pr);
  suite.check(`pricing rejected: ${title}`, /invalid_pricing/.test(e ?? ""), e ?? "");
}
await asOwner();
suite.check("rejected pricing created no order", (await n("select count(*) n from public.orders where customer_phone like '0102000000%'")) === 0);
// editing items later keeps delivery and discount in the total
const oid = (await o.query("select id from public.orders where seller_id=$1 and shipping_fee = 60", [IDS.A])).rows[0].id;
await o.query("insert into public.order_items (order_id, name, quantity, price, position) values ($1,'إضافة',1,10,9)", [oid]);
suite.check("later item change keeps delivery and discount in the total (640.45)", Number((await o.query("select total from public.orders where id=$1", [oid])).rows[0].total) === 640.45);
await asA();
e = await expectError(c, "update public.orders set shipping_fee = 0, discount = 999 where id = $1", [oid]);
suite.check("seller cannot edit delivery or discount directly", /permission denied/.test(e ?? ""), e ?? "");
await asAnon();
suite.check("anon cannot call the priced submit function", /permission denied/.test((await expectError(c, "select public.submit_store_order('shop-a','{}','[]',null,null)")) ?? ""));
await asService();
suite.check("a four-argument call still works through the default pricing argument", (await expectError(c, "select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null::uuid)", [JSON.stringify({ ...cust, phone: "01012340000" }), lines([[shirt, 1]])])) === null);
suite.check("only one submit_store_order signature exists", (await o.query("select count(*) n from pg_proc where proname = 'submit_store_order'")).rows[0].n === '1');

// ---- leads
await asService();
const lead = (name, phone, ln) => expectError(c, "select public.capture_lead('shop-a', $1, $2, $3::jsonb)", [name, phone, ln]);
suite.check("lead capture succeeds", (await lead("هدى", "01155556666", lines([[shirt, 2]]))) === null);
await asOwner();
let ld = (await o.query("select name, items_count, total from public.leads where seller_id=$1", [IDS.A])).rows;
suite.check("lead total comes from the database price (2 x 150)", ld.length === 1 && ld[0].items_count === 2 && Number(ld[0].total) === 300);
await asService();
await lead("هدى", "+20 115 555 6666", lines([[shirt, 1], [shoes, 1]]));
await asOwner();
ld = (await o.query("select items_count, total from public.leads where seller_id=$1", [IDS.A])).rows;
suite.check("same phone updates the lead instead of adding a second", ld.length === 1 && Number(ld[0].total) === 450.5);
await asService();
for (const [t, nm, ph, ln] of [
  ["bad phone", "ليلى", "12", lines([[shirt, 1]])],
  ["short name", "ل", "01155557777", lines([[shirt, 1]])],
  ["quantity 21", "ليلى", "01155557778", lines([[shirt, 21]])],
  ["foreign product", "ليلى", "01155557779", lines([["00000000-0000-4000-8000-000000000009", 1]])],
  ["empty cart", "ليلى", "01155557780", "[]"],
]) {
  await lead(nm, ph, ln);
  await asOwner();
  suite.check(`lead ignored: ${t}`, (await n("select count(*) n from public.leads where phone = $1", [ph])) === 0);
  await asService();
}
await lead("بائع", "01155558888", lines([[shirt, 1]]));
await asA();
suite.check("seller A sees own leads", (await n("select count(*) n from public.leads")) === 2);
await asB();
suite.check("seller B sees none", (await n("select count(*) n from public.leads")) === 0);
await expectError(c, "delete from public.leads");
await asOwner();
suite.check("seller B cannot dismiss seller A leads", (await n("select count(*) n from public.leads")) === 2);
await asA();
await c.query("delete from public.leads where phone = '01155558888'");
suite.check("seller A dismisses own lead", (await n("select count(*) n from public.leads")) === 1);
e = await expectError(c, "insert into public.leads (seller_id, name, phone, phone_key, items_count, total) values ($1,'xx','01111111111','1111111111',1,1)", [IDS.A]);
suite.check("seller cannot insert leads directly", /permission denied/.test(e ?? ""), e ?? "");
await asAnon();
suite.check("anon cannot read leads", /permission denied/.test((await expectError(c, "select * from public.leads")) ?? ""));
suite.check("anon cannot call capture_lead", /permission denied/.test((await expectError(c, "select public.capture_lead('shop-a','xx','01155559999','[]')")) ?? ""));
await asOwner();
for (let k = 0; k < 205; k++) await o.query("insert into public.leads (seller_id, name, phone, phone_key, items_count, total, created_at) values ($1,'عميل','0100000' || lpad($2::text,4,'0'), lpad($2::text,10,'0'),1,1, now() - ($2 || ' minutes')::interval)", [IDS.A, k]);
await asService();
await lead("جديد", "01166667777", lines([[shirt, 1]]));
await asOwner();
suite.check("leads are capped at 200 per seller", (await n("select count(*) n from public.leads where seller_id=$1", [IDS.A])) <= 200);

await c.end();
await o.end();
await stopServer();
suite.finish();
