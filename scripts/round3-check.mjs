/** Round 3: atomic create_order, overflow limits, audit allowlist, free plan range. Real PostgreSQL. */
import { readFileSync } from "node:fs";
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const limits = JSON.parse(readFileSync(new URL("../src/lib/limits.json", import.meta.url), "utf8"));
const suite = createSuite("round3");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const asA = () => actAs(c, { role: "authenticated", sub: IDS.A });
const orderPayload = (over = {}) => JSON.stringify({ customer_name: "عميل", customer_phone: "01011111111", customer_address: "", channel: "whatsapp", notes: "", payment_method: "cash", payment_status: "unpaid", delivery_status: "pending", ...over });
const items = (a) => JSON.stringify(a);
const count = async (t, where = "true") => Number((await o.query(`select count(*) n from public.${t} where ${where}`)).rows[0].n);
const create = (p, i) => c.query("select public.create_order($1::jsonb,$2::jsonb) id", [p, i]);

// ---- 1. atomic creation
await asA();
const r = await create(orderPayload(), items([{ name: "أ", quantity: 3, price: 5.5 }, { name: "ب", quantity: 1, price: 100 }]));
const created = (await o.query("select * from public.orders where id=$1", [r.rows[0].id])).rows[0];
suite.check("create_order: order + 2 items + total (116.50) in one call", created.seller_id === IDS.A && Number(created.total) === 116.5 && (await count("order_items", `order_id='${created.id}'`)) === 2);
suite.check("public_id is 48 hex chars", /^[a-f0-9]{48}$/.test(created.public_id));

const spoof = await create(orderPayload({ seller_id: IDS.B }), items([{ name: "x", quantity: 1, price: 1 }]));
suite.check("seller_id inside the payload is ignored (always auth.uid())", (await o.query("select seller_id from public.orders where id=$1", [spoof.rows[0].id])).rows[0].seller_id === IDS.A);

const before = await count("orders");
const beforeItems = await count("order_items");
const failing = [
  ["item with quantity 0 as 2nd item", [{ name: "ok", quantity: 1, price: 1 }, { name: "bad", quantity: 0, price: 1 }], /invalid_items/],
  ["item with negative price", [{ name: "bad", quantity: 1, price: -1 }], /invalid_items/],
  ["item with 3 decimals", [{ name: "bad", quantity: 1, price: 1.005 }], /invalid_items/],
  ["item name too long", [{ name: "x".repeat(121), quantity: 1, price: 1 }], /invalid_items/],
  ["empty item list", [], /invalid_items/],
  ["price over the per-item limit", [{ name: "bad", quantity: 1, price: limits.maxItemPrice + 1 }], /invalid_items/],
  ["total over the order limit", [{ name: "a", quantity: limits.maxItemQuantity, price: limits.maxItemPrice }], /order_total_too_large/],
  ["quantity as string", [{ name: "a", quantity: "2", price: 1 }], /invalid_items/],
];
for (const [title, list, re] of failing) {
  const e = await expectError(c, "select public.create_order($1::jsonb,$2::jsonb)", [orderPayload(), items(list)]);
  suite.check(`rollback: ${title} -> no order, no items left`, re.test(e ?? "") && (await count("orders")) === before && (await count("order_items")) === beforeItems, e ?? "no error");
}
// failure AFTER the order row and the first items were already inserted (inside the transaction)
await o.query("create or replace function public.test_fail_on_item() returns trigger language plpgsql as $$ begin if new.name = 'FAIL-HERE' then raise exception 'injected_failure'; end if; return new; end $$");
await o.query("create trigger test_fail_on_item before insert on public.order_items for each row execute function public.test_fail_on_item()");
let e = await expectError(c, "select public.create_order($1::jsonb,$2::jsonb)", [orderPayload({ customer_name: "يجب ألا يُحفظ" }), items([{ name: "first", quantity: 1, price: 1 }, { name: "FAIL-HERE", quantity: 1, price: 1 }, { name: "third", quantity: 1, price: 1 }])]);
suite.check("rollback: failure injected on the 2nd row INSIDE the transaction leaves no order and no items", /injected_failure/.test(e ?? "") && (await count("orders")) === before && (await count("order_items")) === beforeItems && (await count("orders", "customer_name='يجب ألا يُحفظ'")) === 0, e ?? "");
await o.query("drop trigger test_fail_on_item on public.order_items");

e = await expectError(c, "select public.create_order($1::jsonb,$2::jsonb)", [orderPayload({ channel: "telegram" }), items([{ name: "x", quantity: 1, price: 1 }])]);
suite.check("rollback: invalid channel (CHECK on orders) leaves nothing", e !== null && (await count("orders")) === before);
await actAs(c, { role: "anon" });
e = await expectError(c, "select public.create_order($1::jsonb,$2::jsonb)", [orderPayload(), items([{ name: "x", quantity: 1, price: 1 }])]);
suite.check("anon cannot execute create_order", /permission denied/.test(e ?? ""), e ?? "");
await actAs(c, { role: "authenticated" });
e = await expectError(c, "select public.create_order($1::jsonb,$2::jsonb)", [orderPayload(), items([{ name: "x", quantity: 1, price: 1 }])]);
suite.check("authenticated role without a user id is refused", /not_authenticated/.test(e ?? ""), e ?? "");

// business rules still apply through the RPC
await asA();
await o.query(`update public.platform_settings set value = jsonb_set(value,'{freePlanMonthlyOrders}','2') where key='platform'`);
await o.query("delete from public.orders where seller_id=$1", [IDS.A]);
await create(orderPayload(), items([{ name: "x", quantity: 1, price: 1 }]));
await create(orderPayload(), items([{ name: "x", quantity: 1, price: 1 }]));
const n2 = await count("orders", `seller_id='${IDS.A}'`);
e = await expectError(c, "select public.create_order($1::jsonb,$2::jsonb)", [orderPayload(), items([{ name: "x", quantity: 1, price: 1 }])]);
suite.check("free plan limit (2) enforced through create_order; 3rd leaves nothing", /free_plan_limit_reached/.test(e ?? "") && (await count("orders", `seller_id='${IDS.A}'`)) === n2 && (await count("order_items", `order_id not in (select id from public.orders)`)) === 0, e ?? "");
await o.query(`update public.platform_settings set value = jsonb_set(value,'{freePlanMonthlyOrders}','50') where key='platform'`);
await o.query(`update public.platform_settings set value = jsonb_set(value,'{maintenanceMode}','true') where key='platform'`);
e = await expectError(c, "select public.create_order($1::jsonb,$2::jsonb)", [orderPayload(), items([{ name: "x", quantity: 1, price: 1 }])]);
suite.check("maintenance mode enforced through create_order", /maintenance_mode/.test(e ?? ""), e ?? "");
await o.query(`update public.platform_settings set value = jsonb_set(value,'{maintenanceMode}','false') where key='platform'`);
await o.query("update public.sellers set status='suspended' where id=$1", [IDS.A]);
e = await expectError(c, "select public.create_order($1::jsonb,$2::jsonb)", [orderPayload(), items([{ name: "x", quantity: 1, price: 1 }])]);
suite.check("suspended seller cannot create orders", /seller_suspended/.test(e ?? ""), e ?? "");
await o.query("update public.sellers set status='active' where id=$1", [IDS.A]);

// ---- 2. overflow
await o.query("delete from public.orders where seller_id=$1", [IDS.A]);
const maxOk = await create(orderPayload(), items([{ name: "max", quantity: limits.maxItemQuantity, price: 10000 }]));
const t = Number((await o.query("select total from public.orders where id=$1", [maxOk.rows[0].id])).rows[0].total);
suite.check(`largest accepted line (9999 x 10000.00 = ${t}) is stored exactly`, t === 99990000);
const exact = await create(orderPayload(), items([{ name: "a", quantity: 3, price: 0.1 }, { name: "b", quantity: 3, price: 0.2 }]));
suite.check("0.1*3 + 0.2*3 is exactly 0.90 (numeric, not floating point)", Number((await o.query("select total from public.orders where id=$1", [exact.rows[0].id])).rows[0].total) === 0.9);
const big = await o.query("insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'عميل','01011111111') returning id", [IDS.B]);
const bid = big.rows[0].id;
e = await expectError(o, "insert into public.order_items (order_id,name,quantity,price) values ($1,'x',1,10000000000)", [bid]);
suite.check("direct insert of price 10,000,000,000 is rejected (no numeric overflow error path)", e !== null, e ?? "");
await o.query("insert into public.order_items (order_id,name,quantity,price) values ($1,'x',9999,1000000)", [bid]).catch((x) => (e = x.message));
suite.check("direct insert: one line of 9999 x 1,000,000 is refused by the order total limit", /order_total_too_large/.test(e ?? ""), e ?? "");
const sums = [];
for (let i = 0; i < 12; i++) sums.push(await expectError(o, "insert into public.order_items (order_id,name,quantity,price) values ($1,'x',9999,1000)", [bid]));
suite.check("direct inserts accumulate: the line pushing the total over 100,000,000 is refused", sums.filter((s) => s && /order_total_too_large/.test(s)).length >= 1 && Number((await o.query("select total from public.orders where id=$1", [bid])).rows[0].total) <= limits.maxOrderTotal, sums.map((s) => (s ? "x" : ".")).join(""));
e = await expectError(o, "update public.orders set total = 100000001 where id=$1", [bid]);
suite.check("orders.total CHECK refuses a total above the limit", e !== null, e ?? "");
suite.check("limit is far below numeric(12,2) capacity", limits.maxOrderTotal < 9999999999.99 / 50);

// update_order_details uses the same validation
await asA();
const mine = (await create(orderPayload(), items([{ name: "x", quantity: 1, price: 1 }]))).rows[0].id;
e = await expectError(c, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [mine, orderPayload(), items([{ name: "a", quantity: limits.maxItemQuantity, price: limits.maxItemPrice }])]);
suite.check("update_order_details refuses an over-limit total and keeps the old items", /order_total_too_large/.test(e ?? "") && (await count("order_items", `order_id='${mine}'`)) === 1, e ?? "");

// ---- 3. audit allowlist (inserted as owner = what the SECURITY DEFINER functions do)
const ins = (action, tt, tid, details) => expectError(o, "insert into public.audit_log (action, actor_id, target_type, target_id, details, actor_email) values ($1,$2,$3,$4,$5::jsonb,'leak@x.com')", [action, IDS.ADMIN, tt, tid, JSON.stringify(details)]);
suite.check("allowed: settings.updated with limit + maintenanceMode", (await ins("settings.updated", "platform_settings", "platform", { freePlanMonthlyOrders: 10, maintenanceMode: false })) === null);
suite.check("allowed: seller.status_changed", (await ins("seller.status_changed", "seller", IDS.B, { status: "suspended" })) === null);
suite.check("actor_email is always nulled", (await count("audit_log", "actor_email is not null")) === 0);
const bad = [
  ["harmless key name carrying a phone number", "seller.status_changed", "seller", IDS.B, { note: "اتصل 01012345678" }],
  ["allowed key with an email as value", "seller.status_changed", "seller", IDS.B, { status: "ali@example.com" }],
  ["allowed key with free text", "seller.status_changed", "seller", IDS.B, { status: "suspended because of John Smith" }],
  ["unknown key 'storeName'", "seller.status_changed", "seller", IDS.B, { status: "active", storeName: "متجر" }],
  ["nested object", "settings.updated", "platform_settings", "platform", { freePlanMonthlyOrders: 10, extra: { a: 1 } }],
  ["limit as string", "settings.updated", "platform_settings", "platform", { freePlanMonthlyOrders: "10" }],
  ["limit out of range", "settings.updated", "platform_settings", "platform", { freePlanMonthlyOrders: 10001 }],
  ["limit with decimals", "settings.updated", "platform_settings", "platform", { freePlanMonthlyOrders: 10.5 }],
  ["unknown action", "user.deleted", "seller", IDS.B, {}],
  ["email as target id", "seller.status_changed", "seller", "ali@example.com", { status: "active" }],
  ["phone as target id", "seller.status_changed", "seller", "01012345678", { status: "active" }],
  ["details null", "settings.updated", "platform_settings", "platform", null],
  ["details array", "settings.updated", "platform_settings", "platform", []],
  ["classic blocked key (password)", "settings.updated", "platform_settings", "platform", { password: "x" }],
];
for (const [title, ...args] of bad) {
  const x = await ins(...args);
  suite.check(`audit rejects: ${title}`, /audit_(details|target|action)_/.test(x ?? ""), x ?? "ACCEPTED");
}
// the real admin RPCs still write valid rows
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa" });
await c.query("select public.admin_update_settings($1::jsonb)", [JSON.stringify({ platformName: "Orderly", freePlanMonthlyOrders: 33, supportWhatsapp: "+201000000000", maintenanceMode: false })]);
await c.query("select public.admin_set_seller_status($1,'suspended')", [IDS.B]);
const rows = (await o.query("select action, details from public.audit_log order by id desc limit 2")).rows;
suite.check("admin RPCs write allowlisted audit rows; support phone is not copied into the log", rows.length === 2 && !JSON.stringify(rows).includes("2010") , JSON.stringify(rows));
await actAs(c, { role: "owner" });
const purge = await o.query("select public.audit_log_purge(interval '90 days')");
suite.check("audit_log_purge still works with the allowlist", purge.rows.length === 1);

// ---- 4. free plan range, SQL side
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa" });
const setLimit = (v) => expectError(c, "select public.admin_update_settings($1::jsonb)", [JSON.stringify({ platformName: "Orderly", freePlanMonthlyOrders: v, supportWhatsapp: "", maintenanceMode: false })]);
for (const v of [limits.freePlanMonthlyOrdersMin, limits.freePlanMonthlyOrdersMax]) suite.check(`SQL accepts the boundary ${v}`, (await setLimit(v)) === null);
for (const v of [0, -1, limits.freePlanMonthlyOrdersMax + 1, 100000, 5.5, "7", null]) {
  const x = await setLimit(v);
  suite.check(`SQL rejects ${JSON.stringify(v)}`, /invalid_settings/.test(x ?? ""), x ?? "ACCEPTED");
}
const raw = await expectError(o, `update public.platform_settings set value = jsonb_set(value,'{freePlanMonthlyOrders}','10001') where key='platform'`);
suite.check("platform_settings CHECK refuses an out-of-range limit even from the table owner", raw !== null, raw ?? "");
const sqlMax = Number((await o.query("select public.free_plan_limit_max() m, public.free_plan_limit_min() n")).rows[0].m);
suite.check("SQL max equals src/lib/limits.json max", sqlMax === limits.freePlanMonthlyOrdersMax);
suite.check("SQL order cap equals limits.json maxOrderTotal", Number((await o.query("select public.max_order_total() m")).rows[0].m) === limits.maxOrderTotal);

await c.end();
await o.end();
await stopServer();
suite.finish({ database: info.version });
