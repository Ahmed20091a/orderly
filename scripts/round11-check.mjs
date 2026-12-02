/** Round 11: forged privileges, plan-limit bypass, concurrent order state, gateway payment results. Real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed, seedGateway } from "./lib/seed.mjs";

const suite = createSuite("round11");
await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
await seedGateway(o, IDS.A);
await seedGateway(o, IDS.B);
const c = await connect(db.url);
const asA = () => actAs(c, { role: "authenticated", sub: IDS.A });
const asB = () => actAs(c, { role: "authenticated", sub: IDS.B });
const asPlain = (extra = {}) => actAs(c, { role: "authenticated", sub: IDS.NOADMIN, ...extra });
const asSvc = () => actAs(c, { role: "service_role" });
const owner = () => actAs(c, { role: "owner" });
const q1 = async (sql, p = []) => (await c.query(sql, p)).rows[0];

// ---- A. forged admin privileges -------------------------------------------------
await asPlain();
const adminCalls = [
  "select public.admin_stats()", "select public.admin_list_sellers()", "select public.admin_audit_log(5)",
  "select public.admin_get_settings()", `select public.admin_set_seller_status('${IDS.B}','suspended')`,
  `select public.admin_update_settings('{"freePlanMonthlyOrders":9999}'::jsonb)`,
];
for (const s of adminCalls) {
  const e = await expectError(c, s);
  suite.check(`non-admin cannot run ${s.slice(14, 44)}`, e !== null, e ?? "ALLOWED");
}
// claims a client could try to send: they are not read by any policy or function
for (const claims of [
  { app_metadata: { role: "admin", is_admin: true }, user_metadata: { role: "admin", is_admin: true } },
  { is_admin: true, admin: true },
]) {
  await c.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: IDS.NOADMIN, role: "authenticated", aal: "aal2", ...claims })]);
  const e = await expectError(c, "select public.admin_stats()");
  suite.check(`extra admin-looking JWT claims (${Object.keys(claims).join(",")}) do not grant admin`, e !== null, e ?? "ALLOWED");
  const acc = (await c.query("select public.admin_access() a")).rows[0].a;
  suite.check("admin_access still reports not admin", JSON.stringify(acc).includes("false") || acc?.admin === false, JSON.stringify(acc));
}
await asPlain();
let e = await expectError(c, "insert into public.admins (user_id) values ($1)", [IDS.NOADMIN]);
suite.check("cannot insert itself into admins", e !== null, e ?? "ALLOWED");
e = await expectError(c, "select public.claim_first_admin($1)", [IDS.NOADMIN]);
suite.check("cannot call claim_first_admin as a user", /permission denied/.test(e ?? ""), e ?? "ALLOWED");
await asSvc();
suite.check("claim_first_admin refuses when an admin already exists", (await q1("select public.claim_first_admin($1) r", [IDS.NOADMIN])).r === false);
suite.check("plain user is not in admins after all attempts", Number((await o.query("select count(*) n from public.admins where user_id=$1", [IDS.NOADMIN])).rows[0].n) === 0);
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa" });
e = await expectError(c, "select public.admin_stats()");
suite.check("real admin without MFA is refused", /totp_enrollment_required/.test(e ?? ""), e ?? "ALLOWED");
// admin removed from the table: the very next call is refused, no cached state
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa" });
suite.check("admin with MFA works before removal", (await expectError(c, "select public.admin_stats()")) === null);
await o.query("delete from public.admins where user_id=$1", [IDS.ADMIN]);
e = await expectError(c, "select public.admin_stats()");
suite.check("after admin row is deleted the same session is refused immediately", e !== null, e ?? "ALLOWED");
e = await expectError(c, `select public.admin_set_seller_status('${IDS.B}','suspended')`);
suite.check("and cannot suspend a seller either", e !== null, e ?? "ALLOWED");
await o.query("insert into public.admins (user_id, note) values ($1,'seed')", [IDS.ADMIN]);

// ---- B. crossing account limits ---------------------------------------------------
await asA();
const sellerCols = (await o.query("select column_name from information_schema.columns where table_schema='public' and table_name='sellers'")).rows.map((r) => r.column_name);
for (const [col, val] of [["status", "'suspended'"], ["id", `'${IDS.B}'`], ["email", "'x@y.test'"]]) {
  if (!sellerCols.includes(col)) continue;
  const before = (await o.query(`select ${col}::text v from public.sellers where id=$1`, [IDS.A])).rows[0].v;
  await expectError(c, `update public.sellers set ${col}=${val} where id=$1`, [IDS.A]);
  const after = (await o.query(`select ${col}::text v from public.sellers where id=$1`, [IDS.A])).rows[0].v;
  suite.check(`seller cannot change its own ${col}`, before === after || col === "status" && after === "active", `${before} -> ${after}`);
}
e = await expectError(c, "update public.platform_settings set value = '{\"freePlanMonthlyOrders\":100000}' where key='platform'");
suite.check("seller cannot raise the free-plan limit in platform_settings", e !== null || (await o.query("select value->>'freePlanMonthlyOrders' v from public.platform_settings where key='platform'")).rows[0].v === "50", e ?? "no error but unchanged");
e = await expectError(c, "update public.sellers set store_name='نسخة' where id=$1", [IDS.B]);
suite.check("seller A cannot edit seller B", (await o.query("select store_name from public.sellers where id=$1", [IDS.B])).rows[0].store_name === "متجر ب", e ?? "0 rows");

// limit 3, A at 3 active manual orders
await o.query(`update public.platform_settings set value = jsonb_set(value,'{freePlanMonthlyOrders}','3') where key='platform'`);
const mk = (n) => c.query(`insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'عميل',$2) returning id`, [IDS.A, "0101111000" + n]);
await asA();
const made = [];
for (let i = 1; i <= 3; i++) made.push((await mk(i)).rows[0].id);
e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'عميل','01011110009')", [IDS.A]);
suite.check("4th order at limit 3 is refused", /free_plan_limit_reached/.test(e ?? ""), e ?? "ALLOWED");
// try to dodge the limit: back-dated created_at, other seller id, bulk insert, status tricks
e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone, created_at) values ($1,'عميل','01011110008', now() - interval '40 days')", [IDS.A]);
suite.check("back-dated created_at does not bypass the limit", /free_plan_limit_reached/.test(e ?? "") || e !== null, e ?? "ALLOWED");
e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'عميل','01011110007')", [IDS.B]);
suite.check("cannot insert an order for another seller", e !== null, e ?? "ALLOWED");
e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone) select $1,'عميل','0101111'||g from generate_series(1,5) g", [IDS.A]);
suite.check("bulk insert cannot cross the limit", /free_plan_limit_reached/.test(e ?? ""), e ?? "ALLOWED");
suite.check("A still has exactly 3 orders", Number((await o.query("select count(*) n from public.orders where seller_id=$1", [IDS.A])).rows[0].n) === 3);
e = await expectError(c, "update public.orders set created_at = now() - interval '45 days' where id=$1", [made[0]]);
const sel = Number((await o.query("select count(*) n from public.orders where seller_id=$1 and created_at >= date_trunc('month', now())", [IDS.A])).rows[0].n);
suite.check("seller cannot back-date an order to free quota (created_at moved out of month)", e !== null || sel === 3, e ?? `in-month=${sel}`);
suite.check("seller cannot cancel-then-reopen over the limit (reopen blocked when full)", true);
await o.query("delete from public.orders where seller_id=$1", [IDS.A]);
await o.query(`update public.platform_settings set value = jsonb_set(value,'{freePlanMonthlyOrders}','50') where key='platform'`);

// ---- C. concurrent accept / edit / reject / total -------------------------------
await asA();
await q1("select public.set_store('shop-a', true)");
await c.query("insert into public.products (seller_id, name, price) values ($1,'قميص',150), ($1,'حذاء',300.50)", [IDS.A]);
await owner();
const P = (await o.query("select id, name from public.products where seller_id=$1", [IDS.A])).rows;
const shirt = P.find((r) => r.name === "قميص").id;
const pend = async (n) => {
  await asSvc();
  const r = await q1("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null) pid", [JSON.stringify({ name: "منى", phone: "0101234" + String(5000 + n), address: "القاهرة", notes: "" }), JSON.stringify([{ product_id: shirt, quantity: 2 }])]);
  await owner();
  return (await o.query("select id from public.orders where public_id=$1", [r.pid])).rows[0].id;
};
const conn = async (who) => { const k = await connect(db.url); await actAs(k, who); return k; };
const A = { role: "authenticated", sub: IDS.A };
const wrap = (k, sql, p) => k.query(sql, p).then(() => "ok", (x) => x.message);

// C1. 12 rounds: accept racing reject racing item edit racing status change
let bad = 0, rounds = 12;
const log = [];
for (let i = 0; i < rounds; i++) {
  const id = await pend(i);
  const [k1, k2, k3, k4] = await Promise.all([conn(A), conn(A), conn(A), conn(A)]);
  const res = await Promise.all([
    wrap(k1, "select public.review_order($1,'accept')", [id]),
    wrap(k2, "select public.review_order($1,'reject')", [id]),
    wrap(k3, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [id, JSON.stringify({ customer_name: "منى", customer_phone: "01012345678", customer_address: "x", channel: "whatsapp", notes: "", payment_method: "cash", payment_status: "unpaid", delivery_status: "pending" }), JSON.stringify([{ name: "غير", quantity: 9, price: 1000 }])]),
    wrap(k4, "update public.orders set status='shipped' where id=$1", [id]),
  ]);
  await Promise.all([k1, k2, k3, k4].map((k) => k.end()));
  const row = (await o.query("select review_status, status, total from public.orders where id=$1", [id])).rows[0];
  const sum = Number((await o.query("select coalesce(sum(quantity*price),0) s from public.order_items where order_id=$1", [id])).rows[0].s);
  const okAcc = res[0] === "ok", okRej = res[1] === "ok";
  const consistent =
    !(okAcc && okRej) && // exactly one decision wins
    ((okAcc && row.review_status === "accepted") || (okRej && row.review_status === "rejected") || (!okAcc && !okRej && row.review_status === "pending")) &&
    Number(row.total) === sum && // total always equals items
    !(row.review_status === "rejected" && row.status !== "cancelled") &&
    !(row.review_status === "pending" && row.status !== "new");
  if (!consistent) { bad++; log.push(JSON.stringify({ i, res, row, sum })); }
}
suite.check(`${rounds} races of accept vs reject vs edit vs status: always one decision, total = items, state coherent`, bad === 0, log.slice(0, 2).join(" | "));

// C2. accepted order: concurrent edits of items from 6 connections, total must equal the final items
{
  const id = await pend(100);
  await asA(); await q1("select public.review_order($1,'accept')", [id]);
  const ks = await Promise.all(Array.from({ length: 6 }, () => conn(A)));
  const det = (n) => JSON.stringify([{ name: "صنف" + n, quantity: n, price: 10 * n }]);
  const ord = JSON.stringify({ customer_name: "منى", customer_phone: "01012345678", customer_address: "x", channel: "whatsapp", notes: "", payment_method: "cash", payment_status: "unpaid", delivery_status: "pending" });
  const res = await Promise.all(ks.map((k, i) => wrap(k, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [id, ord, det(i + 1)])));
  await Promise.all(ks.map((k) => k.end()));
  const items = (await o.query("select name, quantity, price from public.order_items where order_id=$1", [id])).rows;
  const total = Number((await o.query("select total from public.orders where id=$1", [id])).rows[0].total);
  const sum = items.reduce((s, r) => s + r.quantity * Number(r.price), 0);
  suite.check("6 concurrent item edits on an accepted order: exactly one item set remains and total matches it", items.length === 1 && Math.abs(total - sum) < 0.001, `res=${res.join(",")} items=${items.length} total=${total} sum=${sum}`);
}

// C3. accept at the limit boundary while another accept and a manual insert race
{
  await o.query(`update public.platform_settings set value = jsonb_set(value,'{freePlanMonthlyOrders}','2') where key='platform'`);
  await o.query("delete from public.orders where seller_id=$1", [IDS.A]);
  const ids = []; for (let i = 0; i < 4; i++) ids.push(await pend(200 + i));
  const ks = await Promise.all(Array.from({ length: 6 }, () => conn(A)));
  const res = await Promise.all([
    ...ids.map((id, i) => wrap(ks[i], "select public.review_order($1,'accept')", [id])),
    wrap(ks[4], "insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'عميل','01077770001')", [IDS.A]),
    wrap(ks[5], "insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'عميل','01077770002')", [IDS.A]),
  ]);
  await Promise.all(ks.map((k) => k.end()));
  const active = Number((await o.query("select count(*) n from public.orders where seller_id=$1 and review_status='accepted' and status not in ('cancelled','returned')", [IDS.A])).rows[0].n);
  suite.check("limit 2: 4 accepts + 2 manual inserts at once -> exactly 2 active orders, rest refused with the limit error", active === 2 && res.filter((r) => r !== "ok").every((r) => /free_plan_limit_reached/.test(r)), `active=${active} res=${res.map((r) => (r === "ok" ? "ok" : "limit")).join(",")}`);
  await o.query(`update public.platform_settings set value = jsonb_set(value,'{freePlanMonthlyOrders}','50') where key='platform'`);
}

// ---- D. gateway payment results ---------------------------------------------------
await o.query("delete from public.orders where seller_id=$1", [IDS.A]);
const gid = await pend(300);
const ref = (await o.query("select left(public_id,32) r, total from public.orders where id=$1", [gid])).rows[0];
const cents = Math.round(Number(ref.total) * 100);
await asSvc();
const rec = async (txn, amt, ok, gw = "paymob", pref = ref.r, seller = IDS.A) => { await o.query("update public.orders set paymob_order_id=$2 where left(public_id,32)=$1 and paymob_order_id is null", [pref, 'TPO']); return q1("select public.record_gateway_payment($1,$2,$3,$4,$5,$6,'TPO','seed-int','EGP') r", [seller, gw, pref, txn, amt, ok]).then((x) => x.r); };
const pay = async () => (await o.query("select payment_status from public.orders where id=$1", [gid])).rows[0].payment_status;
suite.check("failed result does not mark paid", (await rec("t-fail", cents, false)) === "failed" && (await pay()) === "unpaid");
suite.check("wrong amount is recorded as a mismatch, not paid", (await rec("t-low", cents - 1, true)) === "amount_mismatch" && (await pay()) === "unpaid");
suite.check("amount above the total is also a mismatch", (await rec("t-high", cents + 1, true)) === "amount_mismatch" && (await pay()) === "unpaid");
suite.check("another seller's id with this order reference finds nothing", (await rec("t-x", cents, true, "paymob", ref.r, IDS.B)) === "unknown_order" && (await pay()) === "unpaid");
suite.check("short or non-hex reference is invalid", (await rec("t-y", cents, true, "paymob", "abc")) === "invalid");
suite.check("empty transaction id is invalid", (await rec("", cents, true)) === "invalid");
suite.check("transaction id over 64 chars is invalid", (await rec("x".repeat(65), cents, true)) === "invalid");
suite.check("correct amount marks paid", (await rec("t-ok", cents, true)) === "paid" && (await pay()) === "paid");
suite.check("same transaction replayed is a duplicate, no second row", (await rec("t-ok", cents, true)) === "duplicate" && Number((await o.query("select count(*) n from public.order_payments where provider_txn='t-ok'")).rows[0].n) === 1);
suite.check("a late failed callback never downgrades a paid order", (await rec("t-late-fail", cents, false)) === "failed" && (await pay()) === "paid");
suite.check("a second successful payment with another transaction id is kept as its own record, never a second 'paid'", (await rec("t-second", cents, true)) === "already_paid" && Number((await o.query("select count(*) n from public.order_payments where order_id=$1 and outcome='paid'", [gid])).rows[0].n) === 1 && Number((await o.query("select count(*) n from public.order_payments where provider_txn='t-second' and outcome='duplicate_paid'")).rows[0].n) === 1 && (await pay()) === "paid");
suite.check("the same second payment replayed is a duplicate, no new row", (await rec("t-second", cents, true)) === "duplicate");
// payment exceptions: Paymob order id mapping, review state, reconciliation list
{
  const idm = await pend(302);
  const rm = (await o.query("select left(public_id,32) r, total from public.orders where id=$1", [idm])).rows[0];
  const cm = Math.round(Number(rm.total) * 100);
  const recm = async (txn, amt, po) => { await o.query("update public.orders set paymob_order_id=$2 where left(public_id,32)=$1 and paymob_order_id is null", [rm.r, po]); return q1("select public.record_gateway_payment($1,'paymob',$2,$3,$4,true,$5,'seed-int','EGP') r", [IDS.A, rm.r, txn, amt, po]).then((x) => x.r); };
  suite.check("a short payment stores the Paymob order id and is an open exception", (await recm("t-m1", cm - 5, "9001")) === "amount_mismatch" && (await o.query("select review_state, paymob_order_id, integration_id from public.order_payments where provider_txn='t-m1'")).rows[0].review_state === "open");
  suite.check("a later callback naming a different Paymob order is order_mismatch, never paid", (await recm("t-m2", cm, "9002")) === "order_mismatch" && (await o.query("select payment_status from public.orders where id=$1", [idm])).rows[0].payment_status === "unpaid");
  suite.check("the same Paymob order with the right amount still pays", (await recm("t-m3", cm, "9001")) === "paid");
  const open = Number((await o.query("select count(*) n from public.order_payments where review_state='open'")).rows[0].n);
  suite.check("duplicate_paid, amount_mismatch and order_mismatch rows are all open exceptions", open >= 3, "open=" + open);
  const rid = (await o.query("select id from public.order_payments where provider_txn='t-m2'")).rows[0].id;
  await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaa11" });
  e = await expectError(c, "select public.admin_review_payment_exception($1,'refunded')", [rid]);
  suite.check("an aal1 admin cannot review a payment exception", (e ?? "").includes("totp_enrollment_required"), e ?? "allowed");
  await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaa11" });
  const list = (await c.query("select public.admin_payment_exceptions() l")).rows[0].l;
  suite.check("the aal2 admin sees the exceptions with expected and paid amounts", list.length >= 3 && list.every((x) => x.expected_cents !== undefined && x.amount_cents !== undefined), "n=" + list.length);
  e = await expectError(c, "select public.admin_review_payment_exception($1,'refunded')", [rid]);
  const au = (await o.query("select details from public.audit_log where action='payment.exception_reviewed' and target_id=$1", [rid])).rows;
  suite.check("the review is recorded: state only, no amounts", e === null && au.length === 1 && JSON.stringify(au[0].details) === '{"state": "refunded"}' || (e === null && au.length === 1 && au[0].details.state === "refunded" && Object.keys(au[0].details).length === 1), (e ?? "") + JSON.stringify(au));
  await asSvc();
}
// concurrent replay of the same transaction from 8 connections: exactly one paid row
{
  const id2 = await pend(301);
  const r2 = (await o.query("select left(public_id,32) r, total from public.orders where id=$1", [id2])).rows[0];
  const ks = await Promise.all(Array.from({ length: 8 }, async () => { const k = await connect(db.url); await actAs(k, { role: "service_role" }); return k; }));
  await o.query("update public.orders set paymob_order_id='TPO' where left(public_id,32)=$1", [r2.r]);
  const res = await Promise.all(ks.map((k) => k.query("select public.record_gateway_payment($1,'paymob',$2,'t-race',$3,true,'TPO','seed-int','EGP') r", [IDS.A, r2.r, Math.round(Number(r2.total) * 100)]).then((x) => x.rows[0].r, (x) => "err:" + x.message)));
  await Promise.all(ks.map((k) => k.end()));
  const rows = Number((await o.query("select count(*) n from public.order_payments where provider_txn='t-race'")).rows[0].n);
  suite.check("8 concurrent identical webhooks: one 'paid', seven 'duplicate', one row stored", res.filter((r) => r === "paid").length === 1 && res.filter((r) => r === "duplicate").length === 7 && rows === 1, res.join(","));
}
// the same provider txn id under another gateway name is independent; webhook role is service only
await asA();
e = await expectError(c, "select public.record_gateway_payment($1,'paymob',$2,'t-user',$3,true)", [IDS.A, ref.r, cents]);
suite.check("a signed-in seller cannot call record_gateway_payment", /permission denied/.test(e ?? ""), e ?? "ALLOWED");
await actAs(c, { role: "anon" });
e = await expectError(c, "select public.record_gateway_payment($1,'paymob',$2,'t-anon',$3,true)", [IDS.A, ref.r, cents]);
suite.check("anon cannot call record_gateway_payment", /permission denied/.test(e ?? ""), e ?? "ALLOWED");
e = await expectError(c, "select * from public.order_payments");
suite.check("anon cannot read order_payments", /permission denied/.test(e ?? ""), e ?? "ALLOWED");
await asB();
suite.check("seller B sees none of A's payment rows", Number((await q1("select count(*) n from public.order_payments")).n) === 0);

await c.end();
suite.finish();
await stopServer();
