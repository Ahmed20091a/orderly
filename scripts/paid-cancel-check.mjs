/** Paid-order "cancelled" label: allowed, audited, and unable to touch money. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("paid-cancel");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const mk = async (seller, status = "unpaid", review = "accepted") => {
  const id = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, customer_address, notes, payment_status, review_status, source) values ($1,'عميل','01011111111','عنوان','ملاحظة',$2,$3,$4) returning id", [seller, status, review, review === "pending" ? "storefront" : "manual"])).rows[0].id;
  await o.query("insert into public.order_items (order_id,name,quantity,price,position) values ($1,'بند 1',1,10,0)", [id]);
  return id;
};
const audits = (id) => o.query("select action, actor_id, details from public.audit_log where target_type='order' and target_id=$1 order by id", [id]);
const M = { role: "authenticated", sub: IDS.A };
await actAs(c, M);

// gateway-login session (authenticator, as PostgREST does), the settings-audit-check
// pattern: the 0144 trusted_actor() gate only attributes an actor when session_user
// is authenticator, so the actor assertions below need this session. The merchant's
// own actAs calls keep working: actAs only resets the role and the claims, never
// the session user.
await o.query("do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login; end if; end $$");
await o.query("grant authenticated to authenticator");
await c.query("set session authorization authenticator");
await c.query("set role authenticated");

// 1. the label itself: every status, including cancelled, is settable on a paid order (0084 keeps this)
for (const st of ["new", "confirmed", "preparing", "shipped", "delivered", "cancelled", "returned"]) {
  const id = await mk(IDS.A, "paid");
  const e = await expectError(c, "update public.orders set status=$2 where id=$1", [id, st]);
  suite.check(`paid order: status -> ${st} allowed`, e === null, e ?? "");
}

// 2. the audit trail on a paid order (0084)
{
  const id = await mk(IDS.A, "paid");
  await c.query("update public.orders set status='confirmed' where id=$1", [id]);
  let rows = (await audits(id)).rows;
  suite.check("paid: non-cancel statuses write no cancel audit", rows.length === 0, JSON.stringify(rows));
  await c.query("update public.orders set status='cancelled', notes='تم الاسترداد عبر Paymob' where id=$1", [id]);
  rows = (await audits(id)).rows;
  const a = rows[0] ?? {};
  suite.check("paid -> cancelled: exactly one audit row", rows.length === 1, String(rows.length));
  suite.check("audit: action, actor, from_status, payment state",
    a.action === "order.paid_cancelled" && a.actor_id === IDS.A && a.details?.from_status === "confirmed" && a.details?.payment_status === "paid",
    JSON.stringify(a));
  suite.check("audit: note snapshot captured", a.details?.note === "تم الاسترداد عبر Paymob", JSON.stringify(a.details ?? {}));
  // note is optional: cancelling without typing a note still audits, with no note key
  const id2 = await mk(IDS.A, "paid");
  await c.query("update public.orders set status='cancelled' where id=$1", [id2]);
  const a2 = (await audits(id2)).rows[0] ?? {};
  suite.check("paid -> cancelled with no note: still audited, no note key", a2.action === "order.paid_cancelled" && !("note" in (a2.details ?? {})), JSON.stringify(a2.details ?? {}));
  // an old unchanged note is never copied into the log
  const id2b = await mk(IDS.A, "paid");
  await c.query("update public.orders set notes='ملاحظة قديمة' where id=$1", [id2b]);
  await c.query("update public.orders set status='cancelled' where id=$1", [id2b]);
  const a2b = (await audits(id2b)).rows[0] ?? {};
  suite.check("cancel with unchanged old note: note not copied", !("note" in (a2b.details ?? {})), JSON.stringify(a2b.details ?? {}));
  // refunded orders audit the same way
  const id3 = await mk(IDS.A, "refunded");
  await c.query("update public.orders set status='cancelled' where id=$1", [id3]);
  const a3 = (await audits(id3)).rows[0] ?? {};
  suite.check("refunded -> cancelled: audited with payment state refunded", a3.action === "order.paid_cancelled" && a3.details?.payment_status === "refunded", JSON.stringify(a3.details ?? {}));
}

// 3. unpaid cancels stay ordinary: allowed, no money audit
{
  const id = await mk(IDS.A, "unpaid");
  const e = await expectError(c, "update public.orders set status='cancelled' where id=$1", [id]);
  const rows = (await audits(id)).rows;
  suite.check("unpaid -> cancelled: allowed, no audit row", e === null && rows.length === 0, e ?? JSON.stringify(rows));
}

// 4. the cancel path cannot move money or lines
{
  const id = await mk(IDS.A, "paid");
  let e = await expectError(c, "update public.orders set status='cancelled', payment_status='unpaid' where id=$1", [id]);
  suite.check("cancel + payment_status in one save: refused", (e ?? "").includes("invalid_payment_transition"), e ?? "ALLOWED");
  let row = (await o.query("select status, payment_status from public.orders where id=$1", [id])).rows[0];
  let rows = (await audits(id)).rows;
  suite.check("refused combo changed nothing and wrote no audit", row.status === "new" && row.payment_status === "paid" && rows.length === 0, JSON.stringify({ row, rows }));
  e = await expectError(c, "update public.orders set status='cancelled', total=1 where id=$1", [id]);
  suite.check("cancel + total in one save: refused", e !== null, "ALLOWED");
  await c.query("update public.orders set status='cancelled' where id=$1", [id]);
  e = await expectError(c, "update public.order_items set price=1 where order_id=$1", [id]);
  suite.check("cancelled paid order: lines stay frozen", (e ?? "").includes("order_final"), e ?? "ALLOWED");
  e = await expectError(c, "delete from public.orders where id=$1", [id]);
  suite.check("cancelled paid order: delete stays refused", (e ?? "").includes("order_final"), e ?? "ALLOWED");
  row = (await o.query("select payment_status, total from public.orders where id=$1", [id])).rows[0];
  suite.check("after cancel: payment_status and total untouched", row.payment_status === "paid" && Number(row.total) === 10, JSON.stringify(row));
}

// 5. the reject path stays closed and writes no cancel audit
{
  const id = await mk(IDS.A, "paid", "pending");
  const e = await expectError(c, "select public.review_order($1, 'reject')", [id]);
  suite.check("paid + pending: reject still refused", (e ?? "").includes("paid_order_cannot_reject"), e ?? "ALLOWED");
  const rows = (await audits(id)).rows;
  suite.check("refused reject wrote no audit", rows.length === 0, JSON.stringify(rows));
}

// 6. another merchant cannot cancel it, and cannot write audit rows
{
  const id = await mk(IDS.A, "paid");
  await actAs(c, { role: "authenticated", sub: IDS.B });
  await c.query("update public.orders set status='cancelled' where id=$1", [id]);
  const row = (await o.query("select status from public.orders where id=$1", [id])).rows[0];
  const rows = (await audits(id)).rows;
  suite.check("other merchant: cancel touches nothing (RLS), no audit", row.status === "new" && rows.length === 0, JSON.stringify({ row, rows }));
  const e = await expectError(c, "insert into public.audit_log (action, target_type, target_id) values ('order.paid_cancelled','order',$1)", [id]);
  suite.check("merchant cannot write audit_log directly", e !== null, "ALLOWED");
  await actAs(c, M);
}

// 7. service/owner paths are not audited as merchant cancels
{
  const id = await mk(IDS.A, "paid");
  await o.query("update public.orders set status='cancelled' where id=$1", [id]);
  const rows = (await audits(id)).rows;
  suite.check("owner/service path cancel: no merchant audit row", rows.length === 0, JSON.stringify(rows));
}

// 8. payment transitions are audited (0107): refund writes from/to, blocked paths write nothing
{
  const id = await mk(IDS.A, "paid");
  await c.query("update public.orders set payment_status='refunded' where id=$1", [id]);
  const rows = (await audits(id)).rows;
  const a = rows[0] ?? {};
  suite.check("paid -> refunded: exactly one audit row", rows.length === 1, String(rows.length));
  suite.check("refund audit: action, actor, from/to payment",
    a.action === "order.payment_transition" && a.actor_id === IDS.A && a.details?.from_payment === "paid" && a.details?.to_payment === "refunded",
    JSON.stringify(a));
  // a blocked transition raises before the audit trigger: no row
  const e = await expectError(c, "update public.orders set payment_status='paid' where id=$1", [id]);
  const rows2 = (await audits(id)).rows;
  suite.check("refunded -> paid: refused, no extra audit row", (e ?? "").includes("invalid_payment_transition") && rows2.length === 1, e ?? JSON.stringify(rows2));
  // no-op re-save writes nothing
  await c.query("update public.orders set payment_status='refunded' where id=$1", [id]);
  const rows3 = (await audits(id)).rows;
  suite.check("refunded -> refunded no-op: still one audit row", rows3.length === 1, String(rows3.length));
  // unpaid -> paid is audited too
  const id2 = await mk(IDS.A, "unpaid");
  await c.query("update public.orders set payment_status='paid' where id=$1", [id2]);
  const a2 = (await audits(id2)).rows[0] ?? {};
  suite.check("unpaid -> paid: audited with from/to", a2.action === "order.payment_transition" && a2.details?.from_payment === "unpaid" && a2.details?.to_payment === "paid", JSON.stringify(a2));
  // service/owner path (webhooks) stays unaudited
  const id3 = await mk(IDS.A, "unpaid");
  await o.query("update public.orders set payment_status='paid' where id=$1", [id3]);
  const rows4 = (await audits(id3)).rows;
  suite.check("owner/service payment update: no merchant audit row", rows4.length === 0, JSON.stringify(rows4));
  // another merchant's transition touches nothing and writes no audit
  const id4 = await mk(IDS.A, "paid");
  await actAs(c, { role: "authenticated", sub: IDS.B });
  await c.query("update public.orders set payment_status='refunded' where id=$1", [id4]);
  const rows5 = (await audits(id4)).rows;
  const row5 = (await o.query("select payment_status from public.orders where id=$1", [id4])).rows[0];
  suite.check("other merchant refund: touches nothing (RLS), no audit", row5.payment_status === "paid" && rows5.length === 0, JSON.stringify({ row5, rows5 }));
  await actAs(c, M);
}

await stopServer(info);
suite.finish();
