/** 0108 refund records: idempotent creation, state machine, RLS, immutability, audit. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("refund-records");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const mk = async (seller, payment = "paid", total = 100) => {
  // orders.total is computed from items; price the single item at the wanted total
  const id = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, customer_address, notes, payment_status, review_status, source) values ($1,'عميل','01011111111','عنوان','ملاحظة',$2,'accepted','manual') returning id", [seller, payment])).rows[0].id;
  await o.query("insert into public.order_items (order_id,name,quantity,price,position) values ($1,'بند 1',1,$2,0)", [id, total]);
  return id;
};
const refunds = (id) => o.query("select order_id, amount::numeric a, method, state, reason, created_by from public.order_refunds where order_id=$1", [id]);
const M = { role: "authenticated", sub: IDS.A };
await actAs(c, M);

// 1. paid -> refunded creates exactly one pending full record with actor + amount from the order
{
  const id = await mk(IDS.A, "paid", 120);
  await c.query("update public.orders set payment_status='refunded' where id=$1", [id]);
  const r = (await refunds(id)).rows;
  suite.check("paid->refunded: one pending full record", r.length === 1 && r[0].state === "pending" && r[0].method === "full" && Number(r[0].a) === 120, JSON.stringify(r));
  suite.check("record carries the acting merchant", r[0]?.created_by === IDS.A, JSON.stringify(r));
  // repeat label change to refunded: still one record (idempotent)
  await c.query("update public.orders set payment_status='refunded' where id=$1", [id]);
  suite.check("repeat refunded label: still one record", (await refunds(id)).rows.length === 1, "");
  // amount never exceeds the order total
  suite.check("amount <= order total", Number(r[0].a) <= 120, "");
}

// 2. no record for non-refund transitions
{
  const id = await mk(IDS.A, "unpaid");
  await c.query("update public.orders set payment_status='paid' where id=$1", [id]);
  suite.check("unpaid->paid: no refund record", (await refunds(id)).rows.length === 0, "");
}

// 3. state machine: pending -> completed | failed; finals are final; failure keeps the record
{
  const id = await mk(IDS.A, "paid");
  await c.query("update public.orders set payment_status='refunded' where id=$1", [id]);
  let e = await expectError(c, "select public.seller_mark_refund_state($1, 'pending', null)", [id]);
  suite.check("back to pending refused", (e ?? "").includes("invalid_refund_state"), e ?? "ALLOWED");
  e = await expectError(c, "select public.seller_mark_refund_state($1, 'completed', null)", ["11111111-1111-4111-8111-111111111199"]);
  suite.check("unknown order refused", (e ?? "").includes("refund_not_found") || (e ?? "").includes("forbidden"), e ?? "ALLOWED");
  await c.query("select public.seller_mark_refund_state($1, 'failed', 'gateway rejected')", [id]);
  let r = (await refunds(id)).rows[0] ?? {};
  suite.check("failed keeps the record with reason", r.state === "failed" && r.reason === "gateway rejected", JSON.stringify(r));
  e = await expectError(c, "select public.seller_mark_refund_state($1, 'completed', null)", [id]);
  suite.check("failed is final", (e ?? "").includes("refund_state_final"), e ?? "ALLOWED");
  const a = (await o.query("select action, actor_id, details from public.audit_log where action='order.refund_state' and target_id=$1", [id])).rows;
  suite.check("state change audited", a.length === 1 && a[0].actor_id === IDS.A && a[0].details?.state === "failed", JSON.stringify(a));
  // happy path: pending -> completed
  const id2 = await mk(IDS.A, "paid");
  await c.query("update public.orders set payment_status='refunded' where id=$1", [id2]);
  await c.query("select public.seller_mark_refund_state($1, 'completed', null)", [id2]);
  r = (await refunds(id2)).rows[0] ?? {};
  suite.check("pending -> completed", r.state === "completed", JSON.stringify(r));
  e = await expectError(c, "select public.seller_mark_refund_state($1, 'failed', null)", [id2]);
  suite.check("completed is final", (e ?? "").includes("refund_state_final"), e ?? "ALLOWED");
}

// 4. RLS: another merchant can neither read nor transition the record; audit spoofing refused
{
  const id = await mk(IDS.A, "paid");
  await c.query("update public.orders set payment_status='refunded' where id=$1", [id]);
  await actAs(c, { role: "authenticated", sub: IDS.B });
  let r = (await c.query("select count(*)::int n from public.order_refunds where order_id=$1", [id])).rows[0];
  suite.check("other merchant: record invisible", r.n === 0, JSON.stringify(r));
  let e = await expectError(c, "select public.seller_mark_refund_state($1, 'completed', null)", [id]);
  suite.check("other merchant: transition refused", (e ?? "").includes("forbidden"), e ?? "ALLOWED");
  e = await expectError(c, "insert into public.audit_log (action, actor_id, target_type, target_id, details) values ('order.refund_state', $1, 'order', $2, '{\"state\":\"completed\"}')", [IDS.B, String(id)]);
  suite.check("other merchant: audit insert refused", e !== null, "ALLOWED");
  const unchanged = (await refunds(id)).rows[0] ?? {};
  suite.check("record untouched by other merchant", unchanged.state === "pending", JSON.stringify(unchanged));
  await actAs(c, M);
}

// 5. immutability: an order with a refund record cannot be deleted; record has no direct write path
{
  const id = await mk(IDS.A, "paid");
  await c.query("update public.orders set payment_status='refunded' where id=$1", [id]);
  let e = await expectError(c, "delete from public.orders where id=$1", [id]);
  suite.check("order delete with refund record blocked", e !== null, "ALLOWED");
  suite.check("record survives the delete attempt", (await refunds(id)).rows.length === 1, "");
  e = await expectError(c, "delete from public.order_refunds where order_id=$1", [id]);
  suite.check("refund record: no delete path", e !== null, "ALLOWED");
  e = await expectError(c, "insert into public.order_refunds (order_id, amount, method) values ($1, 1, 'full')", ["11111111-1111-4111-8111-111111111198"]);
  suite.check("refund record: no direct insert path", e !== null, "ALLOWED");
}

// 6. concurrency: two clients refund the same order at once -> exactly one record
{
  const id = await mk(IDS.A, "paid", 60);
  const c2 = await connect(db.url);
  await actAs(c2, M);
  await c.query("begin");
  await c.query("update public.orders set payment_status='refunded' where id=$1", [id]);
  const blocked = c2.query("update public.orders set payment_status='refunded' where id=$1", [id]);
  await new Promise((r) => setTimeout(r, 300));
  await c.query("commit");
  await blocked;
  const n = (await o.query("select count(*)::int n from public.order_refunds where order_id=$1", [id])).rows[0].n;
  suite.check("concurrent refunds: exactly one record", n === 1, String(n));
  await c2.end();
}

await c.end();
await stopServer(info);
suite.finish();
