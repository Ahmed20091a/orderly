/** 0140 digest payment_problems: reviewed-and-kept rows are not a payment problem any more,
 *  while rows still awaiting review and plain failed attempts still are. */
import { startServer, stopServer, freshDb, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("digest-payment-problems");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);

const order = async () => {
  const id = (await o.query(
    "insert into public.orders (seller_id, customer_name, customer_phone, customer_address, notes, payment_status, review_status, source) values ($1,'عميل','01011111111','عنوان','ملاحظة','unpaid','accepted','manual') returning id",
    [IDS.A],
  )).rows[0].id;
  await o.query("insert into public.order_items (order_id,name,quantity,price,position) values ($1,'بند',1,160,0)", [id]);
  return id;
};

/** One payment row on its own order, with the review state the case needs. */
const payment = async ({ outcome, review, txn, cents = 15900, ageHours = 0 }) => {
  const id = await order();
  await o.query(
    `insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome, review_state, created_at)
     values ($1,$2,'paymob',$3,$4,$5,$6, now() - ($7::int * interval '1 hour'))`,
    [id, IDS.A, txn, cents, outcome, review, ageHours],
  );
  return id;
};

const digest = async () => (await o.query("select public.daily_digest() as d")).rows[0].d;

// 1. a kept amount_mismatch is reviewed and settled: it must not be counted
await payment({ outcome: "amount_mismatch", review: "kept", txn: "910000001" });
let d = await digest();
suite.check("kept amount_mismatch is not a payment problem", d.payment_problems === 0, `payment_problems=${d.payment_problems}`);

// 2. a row still awaiting review is counted, and so is a plain failed attempt with no review row
await payment({ outcome: "amount_mismatch", review: "open", txn: "910000002" });
await payment({ outcome: "failed", review: null, txn: "910000003" });
d = await digest();
suite.check("open amount_mismatch + failed attempt are both counted", d.payment_problems === 2, `payment_problems=${d.payment_problems}`);

// 3. a refund requested on the same kind of row still counts: money is not settled yet
await payment({ outcome: "amount_mismatch", review: "refund_requested", txn: "910000004" });
d = await digest();
suite.check("refund_requested still counts", d.payment_problems === 3, `payment_problems=${d.payment_problems}`);

// 4. a refunded review row is resolved: the money went back, so it is not a problem any more
await payment({ outcome: "amount_mismatch", review: "refunded", txn: "910000007" });
d = await digest();
suite.check("refunded review row is not a payment problem", d.payment_problems === 3, `payment_problems=${d.payment_problems}`);

// 5. the 24 hour window is untouched: an old open row is outside it
await payment({ outcome: "amount_mismatch", review: "open", txn: "910000005", ageHours: 30 });
d = await digest();
suite.check("a row older than 24 hours is still outside the window", d.payment_problems === 3, `payment_problems=${d.payment_problems}`);

// 6. the rest of the digest is unchanged by this fix
const paid = await order();
await o.query(
  "insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome) values ($1,$2,'paymob','910000006',16000,'paid')",
  [paid, IDS.A],
);
d = await digest();
suite.check("payments_paid still counts the paid row", d.payments_paid === 1, `payments_paid=${d.payments_paid}`);
suite.check("the other digest keys are still present", ["orders", "orders_value", "new_sellers", "new_customers", "total_sellers", "total_orders", "mail_counted"].every((k) => k in d), Object.keys(d).join(","));

await stopServer(info);
suite.finish();
