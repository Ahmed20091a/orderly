/** Atomic order edit and maintenance mode, on real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("orders-atomic");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const mk = async (seller) => {
  const id = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, customer_address, notes) values ($1,'عميل قديم','01011111111','عنوان قديم','ملاحظة قديمة') returning id", [seller])).rows[0].id;
  await o.query("insert into public.order_items (order_id,name,quantity,price,position) values ($1,'قديم 1',1,10,0),($1,'قديم 2',2,20,1)", [id]);
  return id;
};
const orderA = await mk(IDS.A);
const orderB = await mk(IDS.B);
const payload = (over = {}) => JSON.stringify({ customer_name: "عميل جديد", customer_phone: "01099999999", customer_address: "", channel: "whatsapp", notes: "", payment_method: "cash", payment_status: "partial", delivery_status: "pending", ...over });
const items = (arr) => JSON.stringify(arr);
const c = await connect(db.url);
await actAs(c, { role: "authenticated", sub: IDS.A });

await c.query("select public.update_order_details($1,$2::jsonb,$3::jsonb)", [orderA, payload(), items([{ name: "جديد 1", quantity: 3, price: 5.5 }, { name: "جديد 2", quantity: 1, price: 100 }])]);
let order = (await o.query("select * from public.orders where id=$1", [orderA])).rows[0];
let rows = (await o.query("select name, quantity, price, position from public.order_items where order_id=$1 order by position", [orderA])).rows;
suite.check("success: fields, items and total all change together", order.customer_name === "عميل جديد" && order.customer_address === null && order.notes === null && order.payment_status === "partial" && Number(order.total) === 116.5 && rows.map((r) => r.name).join() === "جديد 1,جديد 2" && rows.map((r) => r.position).join() === "0,1", JSON.stringify({ total: order.total, rows: rows.length }));

// failure after the delete step would have run: item violates a CHECK -> everything rolls back
const before = JSON.stringify([(await o.query("select customer_name, customer_phone, total, payment_status from public.orders where id=$1", [orderA])).rows, (await o.query("select name, quantity, price from public.order_items where order_id=$1 order by position", [orderA])).rows]);
let e = await expectError(c, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [orderA, payload({ customer_name: "يجب ألا يُحفظ", payment_status: "unpaid" }), items([{ name: "ok", quantity: 1, price: 1 }, { name: "bad", quantity: 0, price: 1 }])]);
const after = JSON.stringify([(await o.query("select customer_name, customer_phone, total, payment_status from public.orders where id=$1", [orderA])).rows, (await o.query("select name, quantity, price from public.order_items where order_id=$1 order by position", [orderA])).rows]);
suite.check("failure on the 2nd item rolls back the customer fields AND keeps the old items (atomic)", e !== null && before === after, e ?? "no error");

e = await expectError(c, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [orderA, payload({ customer_phone: "1" }), items([{ name: "x", quantity: 1, price: 1 }])]);
suite.check("invalid customer field (phone too short) rolls back too", e !== null && before === JSON.stringify([(await o.query("select customer_name, customer_phone, total, payment_status from public.orders where id=$1", [orderA])).rows, (await o.query("select name, quantity, price from public.order_items where order_id=$1 order by position", [orderA])).rows]), e ?? "");

for (const bad of ["[]", "{}", "null", JSON.stringify(Array(101).fill({ name: "x", quantity: 1, price: 1 }))]) {
  e = await expectError(c, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [orderA, payload(), bad]);
  suite.check(`items payload ${bad.slice(0, 12)}... is rejected`, (e ?? "").includes("invalid_items"), e ?? "");
}

const otherBefore = (await o.query("select customer_name from public.orders where id=$1", [orderB])).rows[0].customer_name;
e = await expectError(c, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [orderB, payload({ customer_name: "اختراق" }), items([{ name: "x", quantity: 1, price: 1 }])]);
const otherAfter = (await o.query("select customer_name from public.orders where id=$1", [orderB])).rows[0].customer_name;
const otherItems = Number((await o.query("select count(*) n from public.order_items where order_id=$1", [orderB])).rows[0].n);
suite.check("another seller's order: order_not_found, nothing changed, items kept (RLS applies, SECURITY INVOKER)", (e ?? "").includes("order_not_found") && otherBefore === otherAfter && otherItems === 2, e ?? "");
e = await expectError(c, "select public.update_order_details('00000000-0000-4000-8000-000000000000',$1::jsonb,$2::jsonb)", [payload(), items([{ name: "x", quantity: 1, price: 1 }])]);
suite.check("unknown order id: order_not_found", (e ?? "").includes("order_not_found"), e ?? "");
await actAs(c, { role: "anon" });
e = await expectError(c, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [orderA, payload(), items([{ name: "x", quantity: 1, price: 1 }])]);
suite.check("anon cannot execute update_order_details", /permission denied/.test(e ?? ""), e ?? "");

// concurrent edits of the same order: always a consistent final state
await actAs(c, { role: "authenticated", sub: IDS.A });
const conns = await Promise.all(Array.from({ length: 8 }, () => connect(db.url)));
for (const k of conns) await actAs(k, { role: "authenticated", sub: IDS.A });
const results = await Promise.allSettled(conns.map((k, i) => k.query("select public.update_order_details($1,$2::jsonb,$3::jsonb)", [orderA, payload({ customer_name: `عميل ${i}` }), items(Array.from({ length: i + 1 }, (_, j) => ({ name: `صنف ${i}-${j}`, quantity: 1, price: 10 })))])));
const fin = (await o.query("select customer_name, total from public.orders where id=$1", [orderA])).rows[0];
const finItems = (await o.query("select name from public.order_items where order_id=$1", [orderA])).rows;
const winner = Number(fin.customer_name.split(" ")[1]);
suite.check("8 concurrent edits: final items all belong to ONE edit and the total matches them", finItems.length > 0 && finItems.every((r) => r.name.startsWith(`صنف ${winner}-`)) && Number(fin.total) === finItems.length * 10, `ok=${results.filter((r) => r.status === "fulfilled").length} winner=${winner} items=${finItems.length}`);
for (const k of conns) await k.end();

// maintenance mode
await o.query(`update public.platform_settings set value = jsonb_set(value,'{maintenanceMode}','true') where key='platform'`);
e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'عميل','01011111111')", [IDS.A]);
suite.check("maintenance mode blocks new orders", (e ?? "").includes("maintenance_mode"), e ?? "");
const upd = await c.query("update public.orders set status='confirmed' where id=$1 returning id", [orderA]);
suite.check("maintenance mode still allows editing existing orders", upd.rows.length === 1);
await actAs(c, { role: "service_role" });
const pub = (await c.query("select public.get_public_order(public_id) p from public.orders where id=$1", [orderA])).rows[0].p;
suite.check("maintenance mode still allows customers to track orders", pub && pub.status === "confirmed");
await o.query(`update public.platform_settings set value = jsonb_set(value,'{maintenanceMode}','false') where key='platform'`);
await actAs(c, { role: "authenticated", sub: IDS.A });
const okAgain = await c.query("insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'عميل','01011111111') returning id", [IDS.A]);
suite.check("turning maintenance off allows new orders again", okAgain.rows.length === 1);

await c.end();
await o.end();
await stopServer();
suite.finish({ database: info.version });
