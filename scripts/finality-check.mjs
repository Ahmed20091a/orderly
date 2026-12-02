/** Order finality after money moves, the merchant payment_status table, and session revocation. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed, seedGateway } from "./lib/seed.mjs";

const suite = createSuite("finality");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
await seedGateway(o, IDS.A);
const c = await connect(db.url);
const mk = async (seller, status = "unpaid", review = "accepted") => {
  const id = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, customer_address, notes, payment_status, review_status, source) values ($1,'عميل','01011111111','عنوان','ملاحظة',$2,$3,$4) returning id", [seller, status === "refunded" ? "paid" : status, review, review === "pending" ? "storefront" : "manual"])).rows[0].id;
  // round 25: the total is frozen once an order is refunded, so the order is priced while still 'paid' and refunded afterwards
  await o.query("insert into public.order_items (order_id,name,quantity,price,position) values ($1,'بند 1',1,10,0)", [id]);
  if (status === "refunded") await o.query("update public.orders set payment_status='refunded' where id=$1", [id]);
  return id;
};
const M = { role: "authenticated", sub: IDS.A };
await actAs(c, M);

// 1. lines of a paid or refunded order are frozen for the merchant
for (const st of ["paid", "refunded"]) {
  const id = await mk(IDS.A, st);
  let e = await expectError(c, "update public.order_items set name='تغيير' where order_id=$1", [id]);
  suite.check(`${st}: item UPDATE refused`, (e ?? "").includes("order_final"), e ?? "ALLOWED");
  e = await expectError(c, "delete from public.order_items where order_id=$1", [id]);
  suite.check(`${st}: item DELETE refused`, (e ?? "").includes("order_final"), e ?? "ALLOWED");
  e = await expectError(c, "insert into public.order_items (order_id,name,quantity,price,position) values ($1,'جديد',1,5,1)", [id]);
  suite.check(`${st}: item INSERT refused`, (e ?? "").includes("order_final"), e ?? "ALLOWED");
  e = await expectError(c, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [id, JSON.stringify({ customer_name: "عميل", customer_phone: "01099999999", customer_address: "", channel: "whatsapp", notes: "", payment_method: "cash", payment_status: st, delivery_status: "pending" }), JSON.stringify([{ name: "x", quantity: 1, price: 1 }])]);
  suite.check(`${st}: update_order_details (delete+insert of items) refused`, (e ?? "").includes("order_final"), e ?? "ALLOWED");
  const n = Number((await o.query("select count(*) n from public.order_items where order_id=$1", [id])).rows[0].n);
  suite.check(`${st}: items unchanged after refusals`, n === 1, String(n));
}
// unpaid order lines still editable, and a delivery_status change on a paid order still works
const free = await mk(IDS.A, "unpaid");
await c.query("update public.order_items set name='مسموح' where order_id=$1", [free]);
suite.check("unpaid: item UPDATE allowed", true);
const paidForDelivery = await mk(IDS.A, "paid");
await c.query("update public.orders set delivery_status='delivered' where id=$1", [paidForDelivery]);
suite.check("paid: delivery_status still changeable", true);

// 2. deleting an order
let e = await expectError(c, "delete from public.orders where id=$1", [paidForDelivery]);
suite.check("paid order DELETE refused", (e ?? "").includes("order_final"), e ?? "ALLOWED");
const refd = await mk(IDS.A, "refunded");
e = await expectError(c, "delete from public.orders where id=$1", [refd]);
suite.check("refunded order DELETE refused", (e ?? "").includes("order_final"), e ?? "ALLOWED");
const gw = await mk(IDS.A, "unpaid");
await o.query("insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome) values ($3,$1,'paymob',$2,1000,'paid')", [IDS.A, "gw-" + gw.slice(0, 8), gw]);
e = await expectError(c, "delete from public.orders where id=$1", [gw]);
suite.check("unpaid order with a money-moved payment row: DELETE refused", (e ?? "").includes("order_final"), e ?? "ALLOWED");
const rows = Number((await o.query("select count(*) n from public.order_payments where order_id=$1", [gw])).rows[0].n);
suite.check("payment evidence survives the refused delete", rows === 1, String(rows));
const counted = await mk(IDS.A, "unpaid");
e = await expectError(c, "delete from public.orders where id=$1", [counted]);
suite.check("unpaid order counted in this month's quota: delete refused by the quota guard (0020)", (e ?? "").includes("order_counted_this_month"), e ?? "ALLOWED");
const deletable = await mk(IDS.A, "unpaid", "pending");
await c.query("delete from public.orders where id=$1", [deletable]);
suite.check("uncounted unpaid order still deletable by its merchant", Number((await o.query("select count(*) n from public.orders where id=$1", [deletable])).rows[0].n) === 0);

// 3. the merchant payment_status table
const allowed = [["unpaid","partial"],["unpaid","paid"],["partial","paid"],["partial","refunded"],["partial","unpaid"],["paid","refunded"],["unpaid","unpaid"],["paid","paid"],["refunded","refunded"]];
for (const [from, to] of allowed) {
  const id = await mk(IDS.A, from);
  e = await expectError(c, "update public.orders set payment_status=$2 where id=$1", [id, to]);
  suite.check(`${from} -> ${to}: allowed`, e === null, e ?? "");
}
const refused = [["unpaid","refunded"],["paid","unpaid"],["paid","partial"],["refunded","paid"],["refunded","partial"],["refunded","unpaid"]];
for (const [from, to] of refused) {
  const id = await mk(IDS.A, from);
  e = await expectError(c, "update public.orders set payment_status=$2 where id=$1", [id, to]);
  suite.check(`${from} -> ${to}: refused`, (e ?? "").includes("invalid_payment_transition"), e ?? "ALLOWED");
}
// gateway money in play keeps 0073 in force for the paid flip
const g2 = await mk(IDS.A, "unpaid");
await o.query("insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome) values ($3,$1,'paymob',$2,1000,'paid')", [IDS.A, "gw2-" + g2.slice(0, 8), g2]);
e = await expectError(c, "update public.orders set payment_status='paid' where id=$1", [g2]);
suite.check("gateway-held money: cash flip to paid still refused (0073)", (e ?? "").includes("gateway_paid_only"), e ?? "ALLOWED");
// the gateway/owner path is not constrained by the merchant table
await o.query("update public.orders set payment_status='unpaid' where id=$1", [g2]);
suite.check("owner/service path can still set any state", true);
// another merchant's order: RLS blocks before the trigger, nothing leaks
e = await expectError(c, "delete from public.orders where id=$1", [await mk(IDS.B, "unpaid")]);
suite.check("other merchant's unpaid order: delete touches nothing (RLS)", Number((await o.query("select count(*) n from public.orders where seller_id=$1", [IDS.B])).rows[0].n) === 1);

// 4. revoke_user_sessions really invalidates a live session (the rotation-marker cleanup)
const S = "cccccccc-3333-4333-8333-cccccccccccc";
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S });
let ok = await expectError(c, "select * from public.admin_stats()");
suite.check("admin session works before revoke", ok === null, ok ?? "");
await actAs(c, { role: "owner" });
const n = (await o.query("select public.revoke_user_sessions($1) n", [IDS.ADMIN])).rows[0].n;
suite.check("revoke_user_sessions deletes the session row", Number(n) >= 1, String(n));
const c2 = await connect(db.url);
await c2.query("set role authenticated");
await c2.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: IDS.ADMIN, role: "authenticated", aal: "aal2", session_id: S })]);
e = await expectError(c2, "select * from public.admin_stats()");
suite.check("same token after revoke: not_authenticated (old session dead)", (e ?? "").includes("not_authenticated"), e ?? "ALLOWED");
await c2.end();

// update_order_details: header edit of a paid order with unchanged lines works; paying + editing lines in one save works
await actAs(c, M);
const pl = (st, over = {}) => JSON.stringify({ customer_name: "عميل", customer_phone: "01099999999", customer_address: "", channel: "whatsapp", notes: "", payment_method: "cash", payment_status: st, delivery_status: "pending", ...over });
const paidSame = await mk(IDS.A, "paid");
e = await expectError(c, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [paidSame, pl("paid", { customer_name: "اسم جديد" }), JSON.stringify([{ name: "بند 1", quantity: 1, price: 10 }])]);
suite.check("paid order: header edit with unchanged lines is allowed", e === null, e ?? "");
const payNow = await mk(IDS.A, "unpaid");
e = await expectError(c, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [payNow, pl("paid"), JSON.stringify([{ name: "بند 1", quantity: 2, price: 10 }])]);
suite.check("unpaid order: mark paid and change lines in one save is allowed", e === null, e ?? "");
e = await expectError(c, "select public.update_order_details($1,$2::jsonb,$3::jsonb)", [payNow, pl("paid"), JSON.stringify([{ name: "بند 1", quantity: 5, price: 10 }])]);
suite.check("same order, now paid: changing lines is refused", (e ?? "").includes("order_final"), e ?? "ALLOWED");
await actAs(c, { role: "owner" });

// 5. currency of the callback vs the seller's stored currency; failed-rotation audit row
await actAs(c, { role: "owner" });
const cur = async (sellerCur, payCur, tag) => {
  await o.query("update public.sellers set currency=$2 where id=$1", [IDS.A, sellerCur]);
  const id = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, source, review_status, total, paymob_order_id) values ($1,'عميل','01011111111','storefront','accepted',100,'555') returning id, public_id", [IDS.A])).rows[0];
  const r = (await o.query("select public.record_gateway_payment($1,'paymob',left($2,32),$3,10000,true,'555','seed-int',$4) r", [IDS.A, id.public_id, "tx-" + tag, payCur])).rows[0].r;
  return { r, status: (await o.query("select payment_status from public.orders where id=$1", [id.id])).rows[0].payment_status };
};
let x = await cur("EGP", "EGP", "a");
suite.check("EGP seller, EGP callback: paid", x.r === "paid" && x.status === "paid", JSON.stringify(x));
x = await cur("EGP", "USD", "b");
suite.check("EGP seller, USD callback: currency_mismatch, order stays unpaid", x.r === "currency_mismatch" && x.status === "unpaid", JSON.stringify(x));
x = await cur("SAR", "EGP", "c");
suite.check("SAR seller, EGP callback: currency_mismatch", x.r === "currency_mismatch" && x.status === "unpaid", JSON.stringify(x));
const held = Number((await o.query("select count(*) n from public.order_payments where outcome='currency_mismatch' and review_state='open'")).rows[0].n);
suite.check("mismatches are kept as open review rows", held === 2, String(held));
await o.query("update public.sellers set currency='EGP' where id=$1", [IDS.A]);
await o.query("select public.audit_google_rotation_failed($1)", [IDS.A]);
const au = (await o.query("select action, target_type, details from public.audit_log where action='google.rotation_failed'")).rows;
suite.check("rotation failure writes one allowlisted audit row, fixed token only", au.length === 1 && au[0].target_type === "user" && JSON.stringify(au[0].details) === '{"reason":"rotation_failed"}', JSON.stringify(au));
await o.query("select public.audit_google_rotation_failed($1,'cleanup_failed')", [IDS.A]);
suite.check("delete+rotate failure writes a cleanup_failed audit row", Number((await o.query("select count(*) n from public.audit_log where details->>'reason'='cleanup_failed'")).rows[0].n) === 1);
e = await expectError(o, "select public.audit_google_rotation_failed($1,'anything else')", [IDS.A]);
suite.check("audit entry point refuses any other reason", (e ?? "").includes("invalid_request"), e ?? "ALLOWED");
// seller_is_active never returns NULL: no seller row, suspended, or no uid all give false, so the restrictive policies deny
await actAs(c, { role: "authenticated", sub: "99999999-9999-4999-8999-999999999999" });
const nul = (await c.query("select public.seller_is_active() v, (public.seller_is_active() is null) as isnull")).rows[0];
suite.check("seller_is_active: unknown user is false, not NULL", nul.v === false && nul.isnull === false, JSON.stringify(nul));
await actAs(c, { role: "authenticated" });
const nul2 = (await c.query("select public.seller_is_active() v, (public.seller_is_active() is null) as isnull")).rows[0];
suite.check("seller_is_active: no uid in the token is false, not NULL", nul2.v === false && nul2.isnull === false, JSON.stringify(nul2));
await actAs(c, { role: "owner" });
await o.query("update public.sellers set status='suspended' where id=$1", [IDS.B]);
await actAs(c, { role: "authenticated", sub: IDS.B });
const nul3 = (await c.query("select public.seller_is_active() v")).rows[0];
suite.check("seller_is_active: suspended seller is false", nul3.v === false, JSON.stringify(nul3));
e = await expectError(c, "insert into public.products (seller_id, name, price) values ($1,'x',1)", [IDS.B]);
suite.check("restrictive policy blocks a suspended seller's write", e !== null, e ?? "ALLOWED");
await actAs(c, { role: "owner" });
e = await expectError(o, "insert into public.audit_log (action,target_type,target_id,details) values ('google.rotation_failed','user',$1,'{\"reason\":\"free text\"}')", [IDS.A]);
suite.check("free text in that audit action is rejected", (e ?? "").includes("audit_details_rejected"), e ?? "ALLOWED");

// definer gateway path: a refunded order cannot be flipped back to paid by a late callback
{
  const r = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, source, review_status, total, payment_status, paymob_order_id) values ($1,'عميل','01011111111','storefront','accepted',100,'refunded','777') returning id, public_id", [IDS.A])).rows[0];
  const out = (await o.query("select public.record_gateway_payment($1,'paymob',left($2,32),'tx-ref',10000,true,'777','seed-int','EGP') r", [IDS.A, r.public_id])).rows[0].r;
  const st = (await o.query("select payment_status from public.orders where id=$1", [r.id])).rows[0].payment_status;
  suite.check("gateway callback on a refunded order: held (already_paid), stays refunded", out === "already_paid" && st === "refunded", JSON.stringify({ out, st }));
}

// round 7: reject on a paid or refunded order refuses; checkout entry points exclude refunded; service RPCs are not client-callable
{
  for (const st of ["paid", "refunded"]) {
    const id = await mk(IDS.A, st, "pending");
    await actAs(c, M);
    const e = await expectError(c, "select public.review_order($1,'reject')", [id]);
    suite.check(`${st}: reject refused`, (e ?? "").includes("paid_order_cannot_reject"), e ?? "ALLOWED");
    const row = (await o.query("select status, review_status from public.orders where id=$1", [id])).rows[0];
    suite.check(`${st}: order untouched after refused reject`, row.review_status === "pending" && row.status !== "cancelled", JSON.stringify(row));
  }
  const un = await mk(IDS.A, "unpaid", "pending");
  await actAs(c, M);
  await c.query("select public.review_order($1,'reject')", [un]);
  suite.check("unpaid: reject still works", true);
  const rf = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, source, review_status, total, payment_status, status) values ($1,'عميل','01011111111','storefront','accepted',100,'refunded','confirmed') returning public_id", [IDS.A])).rows[0];
  let e = await expectError(o, "select public.prepare_gateway_checkout($1,'paymob')", [rf.public_id]);
  suite.check("prepare_gateway_checkout refuses a refunded order", (e ?? "").includes("already_paid"), e ?? "ALLOWED");
  const ri = (await o.query("select public.record_gateway_intention($1,'999') r", [rf.public_id])).rows[0].r;
  suite.check("record_gateway_intention leaves a refunded order alone", ri === false, String(ri));
  for (const role of ["authenticated", "anon"]) {
    await actAs(c, { role, sub: IDS.A });
    for (const q of ["select public.record_gateway_payment($1,'paymob','x','t',1,true,'1','2','EGP')", "select public.get_gateway_for_webhook($1,'paymob')", "select public.revoke_user_sessions($1)", "select public.daily_digest()"]) {
      const err = await expectError(c, q, q.includes("daily_digest") ? [] : [IDS.A]);
      suite.check(`${role}: ${q.slice(7, 40)} not executable`, (err ?? "").includes("permission denied"), err ?? "ALLOWED");
    }
  }
  await actAs(c, M);
}

// round 7b: merchant inserts, and the Paymob order match is mandatory for a success
{
  await actAs(c, M);
  let e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone, payment_status, total) values ($1,'xx','01011111111','paid',99999)", [IDS.A]);
  suite.check("direct INSERT of a paid order refused", (e ?? "").includes("invalid_payment_transition"), e ?? "ALLOWED");
  e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone, payment_status, total) values ($1,'xx','01011111111','refunded',5)", [IDS.A]);
  suite.check("direct INSERT of a refunded order refused", (e ?? "").includes("invalid_payment_transition"), e ?? "ALLOWED");
  const id = (await c.query("insert into public.orders (seller_id, customer_name, customer_phone, total) values ($1,'xx','01011111111',99999) returning id", [IDS.A])).rows[0].id;
  const t = Number((await o.query("select total from public.orders where id=$1", [id])).rows[0].total);
  suite.check("direct INSERT with a spoofed total is stored as 0", t === 0, String(t));
  const mkO = (st) => c.query("select public.create_order($1::jsonb,$2::jsonb) id", [JSON.stringify({ customer_name: "xx", customer_phone: "01011111111", channel: "whatsapp", payment_method: "cash", payment_status: st, delivery_status: "pending", total: 99999 }), JSON.stringify([{ name: "x", quantity: 2, price: 5 }])]);
  for (const st of ["unpaid", "partial", "paid"]) {
    const r = (await mkO(st)).rows[0].id;
    const row = (await o.query("select payment_status, total from public.orders where id=$1", [r])).rows[0];
    suite.check(`create_order ${st}: status kept, total from lines`, row.payment_status === st && Number(row.total) === 10, JSON.stringify(row));
  }
  e = await expectError(c, "select public.create_order($1::jsonb,$2::jsonb)", [JSON.stringify({ customer_name: "xx", customer_phone: "01011111111", channel: "whatsapp", payment_method: "cash", payment_status: "refunded", delivery_status: "pending" }), JSON.stringify([{ name: "x", quantity: 1, price: 5 }])]);
  suite.check("create_order refunded refused", (e ?? "").includes("invalid_payment_transition"), e ?? "ALLOWED");

  const sf = async (intent) => (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, source, review_status, total, paymob_order_id) values ($1,'عميل','01011111111','storefront','accepted',100,$2) returning public_id", [IDS.A, intent])).rows[0].public_id;
  const pay = async (pid, ord, txn) => (await o.query("select public.record_gateway_payment($1,'paymob',left($2,32),$3,10000,true,$4,'seed-int','EGP') r", [IDS.A, pid, txn, ord])).rows[0].r;
  suite.check("success without a Paymob order id: order_mismatch", (await pay(await sf("500"), null, "m1")) === "order_mismatch");
  suite.check("success on an order with no recorded intention: order_mismatch", (await pay(await sf(null), "500", "m2")) === "order_mismatch");
  suite.check("success for another intention: order_mismatch", (await pay(await sf("500"), "501", "m3")) === "order_mismatch");
  suite.check("success for the recorded intention: paid", (await pay(await sf("500"), "500", "m4")) === "paid");
}

// round 8: a currency_mismatch row is reviewable by the admin like the other held-money outcomes
{
  const sid = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, source, review_status, total, paymob_order_id) values ($1,'عميل','01011111111','storefront','accepted',100,'cm1') returning id, public_id", [IDS.A])).rows[0];
  await o.query("update public.sellers set currency='EGP' where id=$1", [IDS.A]);
  const out = (await o.query("select public.record_gateway_payment($1,'paymob',left($2,32),'t-cm','10000'::bigint,true,'cm1','seed-int','USD') r", [IDS.A, sid.public_id])).rows[0].r;
  const pid = (await o.query("select id from public.order_payments where provider_txn='t-cm'")).rows[0].id;
  await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaa11" });
  const e = await expectError(c, "select public.admin_review_payment_exception($1,'refund_requested')", [pid]);
  const st = (await o.query("select review_state from public.order_payments where id=$1", [pid])).rows[0].review_state;
  const listed = (await c.query("select public.admin_payment_exceptions() r")).rows[0].r.some((x) => x.id === pid);
  suite.check("currency_mismatch: recorded, listed and reviewable", out === "currency_mismatch" && e === null && st === "refund_requested" && listed, JSON.stringify({ out, e, st, listed }));
  await actAs(c, M);
}

// round 8 close: NULL success and NULL currency never reach the paid branch
{
  const nu = async (tag) => (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, source, review_status, total, paymob_order_id) values ($1,'عميل','01011111111','storefront','accepted',100,'nn1') returning id, public_id", [IDS.A])).rows[0];
  await o.query("update public.sellers set currency='EGP' where id=$1", [IDS.A]);
  const a = await nu();
  const r1 = (await o.query("select public.record_gateway_payment($1,'paymob',left($2,32),'t-nn1',10000,null,'nn1','seed-int','EGP') r", [IDS.A, a.public_id])).rows[0].r;
  const st1 = (await o.query("select payment_status from public.orders where id=$1", [a.id])).rows[0].payment_status;
  const rows1 = Number((await o.query("select count(*) n from public.order_payments where provider_txn='t-nn1'")).rows[0].n);
  suite.check("NULL success: invalid, order unpaid, no row written", r1 === "invalid" && st1 === "unpaid" && rows1 === 0, JSON.stringify({ r1, st1, rows1 }));
  const r2 = (await o.query("select public.record_gateway_payment($1,'paymob',left($2,32),'t-nn2',10000,true,'nn1','seed-int',null) r", [IDS.A, a.public_id])).rows[0].r;
  const st2 = (await o.query("select payment_status from public.orders where id=$1", [a.id])).rows[0].payment_status;
  suite.check("NULL currency on a success: currency_mismatch, order unpaid", r2 === "currency_mismatch" && st2 === "unpaid", JSON.stringify({ r2, st2 }));
  const r3 = (await o.query("select public.record_gateway_payment($1,'paymob',left($2,32),'t-nn3',10000,true,'nn1','seed-int','') r", [IDS.A, a.public_id])).rows[0].r;
  suite.check("empty currency on a success: currency_mismatch", r3 === "currency_mismatch", r3);
}

await c.end();
await c2.end();
await o.end();
await stopServer(info);
suite.finish();
