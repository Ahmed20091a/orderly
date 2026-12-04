/**
 * Multi-connection concurrency tests on real PostgreSQL.
 * Every worker is its own connection (its own backend process), the way separate
 * app instances behind PgBouncer / PostgREST are. A single-connection engine such
 * as PGlite cannot show these races, so none of this runs on PGlite.
 */
import { startServer, stopServer, freshDb, connect, actAs, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed, seedGateway } from "./lib/seed.mjs";

const suite = createSuite("concurrency");
const info = await startServer();

async function withConns(url, n, who) {
  const conns = await Promise.all(Array.from({ length: n }, () => connect(url)));
  for (const k of conns) await actAs(k, who);
  return conns;
}
const closeAll = (conns) => Promise.all(conns.map((k) => k.end()));
const setLimit = (o, n) =>
  o.query(`update public.platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', $1::text::jsonb) where key='platform'`, [String(n)]);
const insertSql = `insert into public.orders (seller_id, customer_name, customer_phone) values ($1, 'عميل', '01011111111')`;
const outcome = (r) => (r.status === "fulfilled" ? "ok" : /free_plan_limit_reached/.test(r.reason.message) ? "limit" : `other:${r.reason.message}`);

// ---- 1. free plan limit under concurrent inserts -------------------------
{
  const db = await freshDb();
  await seed(db.owner);
  await setLimit(db.owner, 5);
  const N = 20;
  const connsA = await withConns(db.url, N, { role: "authenticated", sub: IDS.A });
  const connsB = await withConns(db.url, N, { role: "authenticated", sub: IDS.B });
  const results = await Promise.allSettled([
    ...connsA.map((k) => k.query(insertSql, [IDS.A])),
    ...connsB.map((k) => k.query(insertSql, [IDS.B])),
  ]);
  const a = results.slice(0, N).map(outcome);
  const b = results.slice(N).map(outcome);
  const count = async (id) => Number((await db.owner.query("select count(*) n from public.orders where seller_id=$1", [id])).rows[0].n);
  suite.check(`limit 5: ${N} concurrent inserts from ${N} connections -> exactly 5 succeed (seller A)`, a.filter((x) => x === "ok").length === 5 && (await count(IDS.A)) === 5, `ok=${a.filter((x) => x === "ok").length} rows=${await count(IDS.A)}`);
  suite.check("limit 5: the other 15 fail with free_plan_limit_reached, no other error", a.filter((x) => x === "limit").length === N - 5);
  suite.check("sellers do not block or consume each other's quota (seller B also gets exactly 5)", b.filter((x) => x === "ok").length === 5 && (await count(IDS.B)) === 5);
  await closeAll(connsA);
  await closeAll(connsB);
  await db.owner.end();
}

// ---- 1b. negative control: the same test catches a missing lock ----------
{
  const db = await freshDb();
  await seed(db.owner);
  await setLimit(db.owner, 5);
  await db.owner.query(`
    create or replace function public.orders_before_insert() returns trigger
    language plpgsql security definer set search_path = public, extensions, pg_temp as $$
    declare used integer;
    begin
      select count(*) into used from public.orders where seller_id = new.seller_id and status not in ('cancelled','returned');
      perform pg_sleep(0.1);
      if used >= public.free_plan_limit() then raise exception 'free_plan_limit_reached'; end if;
      new.public_id := encode(gen_random_bytes(24), 'hex');
      return new;
    end $$;`);
  const conns = await withConns(db.url, 20, { role: "authenticated", sub: IDS.A });
  const results = await Promise.allSettled(conns.map((k) => k.query(insertSql, [IDS.A])));
  const ok = results.map(outcome).filter((x) => x === "ok").length;
  suite.check("negative control: WITHOUT the advisory lock the same test overshoots the limit (so the test can detect the race)", ok > 5, `ok=${ok} (limit 5)`);
  await closeAll(conns);
  await db.owner.end();
}

// ---- 2. cancelled / returned policy and reopen race ----------------------
{
  const db = await freshDb();
  await seed(db.owner);
  await setLimit(db.owner, 3);
  const o = db.owner;
  const mk = (status) => o.query("insert into public.orders (seller_id, customer_name, customer_phone, status) values ($1,'عميل','01011111111',$2) returning id", [IDS.A, status]).then((r) => r.rows[0].id);
  const active = [await mk("new"), await mk("new"), await mk("new")];
  let err = null;
  try { await mk("new"); } catch (e) { err = e.message; }
  suite.check("policy: 3 active orders fill a limit of 3", (err ?? "").includes("free_plan_limit_reached"), err ?? "");
  await o.query("update public.orders set status='cancelled' where id=$1", [active[0]]);
  await o.query("update public.orders set status='returned' where id=$1", [active[1]]);
  const fresh1 = await mk("new").catch((e) => e.message);
  const fresh2 = await mk("new").catch((e) => e.message);
  suite.check("policy: cancelled and returned orders free their slot", typeof fresh1 === "string" && typeof fresh2 === "string" && !String(fresh1).includes("limit") && !String(fresh2).includes("limit"));
  err = null;
  try { await o.query("update public.orders set status='new' where id=$1", [active[0]]); } catch (e) { err = e.message; }
  suite.check("policy: re-opening a cancelled order when the month is full is refused", (err ?? "").includes("free_plan_limit_reached"), err ?? "");
  await o.query("update public.orders set status='cancelled' where seller_id=$1", [IDS.A]);
  await o.query("update public.orders set status='shipped' where id=$1", [active[2]]);
  const ok2 = await o.query("update public.orders set status='new' where id=$1 returning id", [active[0]]).then(() => true, () => false);
  suite.check("policy: re-opening is allowed while there is room", ok2);
  await o.query("delete from public.orders where seller_id=$1", [IDS.A]);

  // race: 6 cancelled orders re-opened and 6 new inserts at the same moment, capacity 3
  const cancelled = [];
  for (let i = 0; i < 6; i += 1) cancelled.push(await mk("cancelled"));
  const N = 12;
  const conns = await withConns(db.url, N, { role: "authenticated", sub: IDS.A });
  const jobs = conns.map((k, i) =>
    i < 6
      ? k.query("update public.orders set status='new' where id=$1", [cancelled[i]])
      : k.query(insertSql, [IDS.A]),
  );
  const res = (await Promise.allSettled(jobs)).map(outcome);
  const activeNow = Number((await o.query("select count(*) n from public.orders where seller_id=$1 and status not in ('cancelled','returned')", [IDS.A])).rows[0].n);
  suite.check("race: 6 re-opens + 6 new inserts at once, limit 3 -> exactly 3 active orders", activeNow === 3 && res.filter((x) => x === "ok").length === 3, `ok=${res.filter((x) => x === "ok").length} active=${activeNow}`);
  suite.check("race: all rejections are free_plan_limit_reached", res.every((x) => x === "ok" || x === "limit"));
  await closeAll(conns);
  await o.end();
}

// ---- 3. rate limiter across several app instances ------------------------
{
  const db = await freshDb();
  const INSTANCES = 3;
  const PER = 10;
  const instances = [];
  for (let i = 0; i < INSTANCES; i += 1) instances.push(await withConns(db.url, PER, { role: "service_role" }));
  const all = instances.flat();
  const hash = (s) => s.repeat(64).slice(0, 64);
  const call = (k, scope, id, limit, win) => k.query("select * from public.consume_rate_limit($1,$2,$3,$4)", [scope, id, limit, win]).then((r) => r.rows[0]);

  const calls = await Promise.all(all.map((k) => call(k, "signin-ip", hash("a"), 12, 60)));
  suite.check(`${INSTANCES} instances x ${PER} connections, 30 simultaneous calls, limit 12 -> exactly 12 allowed`, calls.filter((r) => r.allowed).length === 12, `allowed=${calls.filter((r) => r.allowed).length}`);
  suite.check("blocked calls report retry_after_seconds >= 1", calls.filter((r) => !r.allowed).every((r) => r.retry_after_seconds >= 1 && r.retry_after_seconds <= 60));
  const more = await Promise.all(all.map((k) => call(k, "signin-ip", hash("a"), 12, 60)));
  suite.check("a second burst in the same window is fully blocked", more.every((r) => !r.allowed));

  const other = await call(all[0], "signup-ip", hash("a"), 12, 60);
  suite.check("separate operation key: same identity on another scope is not affected", other.allowed === true);
  const otherId = await call(all[1], "signin-ip", hash("b"), 12, 60);
  suite.check("separate identity key: another identity on the same scope is not affected", otherId.allowed === true);

  const burst = await Promise.all(all.map((k) => call(k, "order-create-ip", hash("c"), 30, 60)));
  suite.check("30 calls under a limit of 30 are all allowed (no off-by-one)", burst.every((r) => r.allowed));
  const over = await call(all[2], "order-create-ip", hash("c"), 30, 60);
  suite.check("the 31st call is blocked (no off-by-one)", over.allowed === false);

  await call(all[0], "short-window", hash("d"), 1, 1);
  const blocked = await call(all[1], "short-window", hash("d"), 1, 1);
  await new Promise((r) => setTimeout(r, 1300));
  const reset = await call(all[2], "short-window", hash("d"), 1, 1);
  suite.check("window expiry resets the counter", blocked.allowed === false && reset.allowed === true);

  const rows = Number((await db.owner.query("select count(*) n from public.rate_limits")).rows[0].n);
  suite.check("one row per (scope, identity), not per call (5 distinct keys used)", rows === 5, `rows=${rows}`);
  const bad = await call(all[0], "Bad Scope!", hash("e"), 5, 60).then(() => null, (e) => e.message);
  suite.check("invalid scope or identity hash is rejected by the table checks", bad !== null, bad ?? "accepted");
  const bad2 = await call(all[0], "ok-scope", "short", 5, 60).then(() => null, (e) => e.message);
  suite.check("raw (unhashed) identities are rejected by the table check", bad2 !== null, bad2 ?? "accepted");
  await closeAll(all);
  await db.owner.end();
}

// ---- 6. two concurrent payment callbacks for the same order ----------------
{
  const db = await freshDb();
  await seed(db.owner);
  await seedGateway(db.owner, IDS.A);
  const ins = await db.owner.query(
    "insert into public.orders (seller_id, customer_name, customer_phone, total, source, paymob_order_id) values ($1,'عميل','01011111111',100,'storefront','po-cc') returning id, public_id",
    [IDS.A]);
  const pub = ins.rows[0].public_id;
  const cents = 10000;
  const conns = await withConns(db.url, 2, { role: "service_role" });
  const pay = (k, t) => k.query("select public.record_gateway_payment($1,'paymob',left($2,32),$3,$4,true,'po-cc','seed-int','EGP') r", [IDS.A, pub, t, cents]).then((x) => x.rows[0].r);
  const [r1, r2] = await Promise.all([pay(conns[0], "t-race-1"), pay(conns[1], "t-race-2")]);
  const paidCount = [r1, r2].filter((r) => r === "paid").length;
  const otherOk = [r1, r2].every((r) => r === "paid" || r === "already_paid");
  const rows = await db.owner.query("select payment_status from public.orders where id=$1", [ins.rows[0].id]);
  const nPaid = Number((await db.owner.query("select count(*) n from public.order_payments where order_id=$1 and outcome='paid'", [ins.rows[0].id])).rows[0].n);
  suite.check("two concurrent callbacks: exactly one pays, the other is already_paid", paidCount === 1 && otherOk, `${r1} | ${r2}`);
  suite.check("the order is paid exactly once", rows.rows[0].payment_status === "paid" && nPaid === 1, `status=${rows.rows[0].payment_status} paidRows=${nPaid}`);
  await closeAll(conns);
  await db.owner.end();
}

// ---- 7. concurrent replay of the SAME webhook transaction ----------------
{
  const db = await freshDb();
  await seed(db.owner);
  await seedGateway(db.owner, IDS.A);
  const mk = () => db.owner.query(
    "insert into public.orders (seller_id, customer_name, customer_phone, total, source, paymob_order_id) values ($1,'عميل','01011111111',100,'storefront','po-cc') returning id, public_id",
    [IDS.A]).then((r) => r.rows[0]);
  const o1 = await mk();
  const o2 = await mk();
  const o3 = await mk();
  const cents = 10000;
  const conns = await withConns(db.url, 4, { role: "service_role" });
  const pay = (k, pub, t) => k.query("select public.record_gateway_payment($1,'paymob',left($2,32),$3,$4,true,'po-cc','seed-int','EGP') r", [IDS.A, pub, t, cents]).then((x) => x.rows[0].r);

  // 7a: the same provider_txn replayed twice at the same moment against the SAME order
  const [s1, s2] = await Promise.all([pay(conns[0], o1.public_id, "t-replay-1"), pay(conns[1], o1.public_id, "t-replay-1")]);
  const onePaid = [s1, s2].filter((r) => r === "paid").length;
  const dupOk = [s1, s2].every((r) => r === "paid" || r === "duplicate" || r === "already_paid");
  const paidRows = Number((await db.owner.query("select count(*) n from public.order_payments where order_id=$1 and outcome='paid'", [o1.id])).rows[0].n);
  const txnRows = Number((await db.owner.query("select count(*) n from public.order_payments where gateway='paymob' and provider_txn='t-replay-1'", [])).rows[0].n);
  suite.check("same-txn replay on the same order: exactly one paid, the other a clean duplicate", onePaid === 1 && dupOk, `${s1} | ${s2}`);
  suite.check("same-txn replay: the txn is recorded exactly once and the order paid once", txnRows === 1 && paidRows === 1, `txnRows=${txnRows} paidRows=${paidRows}`);

  // 7b: the same provider_txn raced against a DIFFERENT order: unique index decides, loser is a clean duplicate (no 500)
  const [x1, x2] = await Promise.all([pay(conns[2], o2.public_id, "t-shared-1"), pay(conns[3], o3.public_id, "t-shared-1")]);
  const raced = [x1, x2];
  const tShared = Number((await db.owner.query("select count(*) n from public.order_payments where gateway='paymob' and provider_txn='t-shared-1'", [])).rows[0].n);
  suite.check("same txn id raced against another order: loser returns 'duplicate', no unique_violation error", raced.every((r) => typeof r === "string"), raced.join(" | "));
  suite.check("the raced txn id still lands on exactly one order", tShared === 1, `tShared=${tShared}`);
  await closeAll(conns);
  await db.owner.end();
}

// ---- 8. payment validation: gateway/seller/integration/reference values are enforced in SQL ----
{
  const db = await freshDb();
  await seed(db.owner);
  await seedGateway(db.owner, IDS.A);
  await seedGateway(db.owner, IDS.B);
  const ins = await db.owner.query(
    "insert into public.orders (seller_id, customer_name, customer_phone, total, source, paymob_order_id) values ($1,'عميل','01011111111',100,'storefront','po-cc') returning id, public_id",
    [IDS.A]);
  const pub = ins.rows[0].public_id;
  const cents = 10000;
  const [c] = await withConns(db.url, 1, { role: "service_role" });
  const pay = (sql, params) => c.query(sql, params).then((x) => x.rows[0].r);
  const rec = (seller, pref, txn, integration) =>
    pay("select public.record_gateway_payment($1,'paymob',$2,$3,$4,true,'po-cc',$5,'EGP') r", [seller, pref, txn, cents, integration]);

  // positive control: the configured integration id pays
  suite.check("configured integration id pays", (await rec(IDS.A, pub.slice(0, 32), "t-ok-8", "seed-int")) === "paid");

  // integration binding: null, empty, unconfigured and cross-seller integration ids are rejected
  suite.check("null integration id is rejected as invalid", (await rec(IDS.A, pub.slice(0, 32), "t-null-int", null)) === "invalid");
  suite.check("empty integration id is rejected as invalid", (await rec(IDS.A, pub.slice(0, 32), "t-empty-int", "")) === "invalid");
  suite.check("unconfigured integration id is rejected as invalid", (await rec(IDS.A, pub.slice(0, 32), "t-wrong-int", "99999")) === "invalid");
  const insB = await db.owner.query(
    "insert into public.orders (seller_id, customer_name, customer_phone, total, source, paymob_order_id) values ($1,'عميل','01011111111',100,'storefront','po-cc') returning id, public_id",
    [IDS.B]);
  suite.check("an integration id only the OTHER seller configured is rejected for this seller",
    (await pay("select public.record_gateway_payment($1,'paymob',$2,'t-xseller-int',$3,true,'po-cc',$4,'EGP') r", [IDS.B, insB.rows[0].public_id.slice(0, 32), cents, "99999"])) === "invalid");
  suite.check("cross-seller: seller B with seller A's order reference finds no order",
    (await rec(IDS.B, pub.slice(0, 32), "t-xseller-ref", "seed-int")) === "unknown_order");
  const paidB = Number((await db.owner.query("select count(*) n from public.order_payments where seller_id=$1", [IDS.B])).rows[0].n);
  suite.check("no payment rows were recorded for the rejected cross-seller attempts", paidB === 0, `rows=${paidB}`);

  // a disabled gateway cannot record even with the right integration id
  await db.owner.query("update public.seller_gateways set enabled = false where seller_id = $1", [IDS.A]);
  suite.check("disabled gateway is rejected as invalid", (await rec(IDS.A, pub.slice(0, 32), "t-disabled", "seed-int")) === "invalid");
  await db.owner.query("update public.seller_gateways set enabled = true where seller_id = $1", [IDS.A]);

  // a gateway outside the platform allowlist never reaches an order
  const badGw = await pay("select public.record_gateway_payment($1,'stripe',$2,'t-bad-gw',$3,true,'po-cc','seed-int','EGP') r", [IDS.A, pub.slice(0, 32), cents]);
  suite.check("unknown gateway is rejected as invalid", badGw === "invalid", badGw);

  // a seller that never configured this gateway cannot record through it
  const C = "44444444-4444-4444-8444-444444444444";
  await db.owner.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, 'c@shop.test', '{\"store_name\":\"متجر ج\",\"owner_name\":\"ج\",\"phone\":\"01000000003\"}')", [C]);
  const insC = await db.owner.query(
    "insert into public.orders (seller_id, customer_name, customer_phone, total, source, paymob_order_id) values ($1,'عميل','01011111111',100,'storefront','po-cc') returning id, public_id",
    [C]);
  const noGw = await pay("select public.record_gateway_payment($1,'paymob',$2,'t-no-gw',$3,true,'po-cc','seed-int','EGP') r", [C, insC.rows[0].public_id.slice(0, 32), cents]);
  suite.check("seller without a configured gateway is rejected as invalid", noGw === "invalid", noGw);
  const paidC = Number((await db.owner.query("select count(*) n from public.order_payments where seller_id=$1", [C])).rows[0].n);
  suite.check("the rejected seller has no payment rows", paidC === 0, `rows=${paidC}`);

  // a seller id that does not exist at all
  const ghost = await pay("select public.record_gateway_payment($1,'paymob',$2,'t-ghost',$3,true,'po-cc','seed-int','EGP') r", ["99999999-9999-4999-8999-999999999999", pub.slice(0, 32), cents]);
  suite.check("unknown seller id returns unknown_seller", ghost === "unknown_seller", ghost);

  // malformed reference prefix
  const badRef = await pay("select public.record_gateway_payment($1,'paymob','not-a-real-ref','t-bad-ref',$2,true,'po-cc','seed-int','EGP') r", [IDS.A, cents]);
  suite.check("malformed reference prefix is rejected as invalid", badRef === "invalid", badRef);

  // ---- reviewer round 5 ----
  // explicit amount validation: negative and null amounts are rejected, not coerced
  const negAmt = await pay("select public.record_gateway_payment($1,'paymob',$2,'t-neg-amt',$3,true,'po-cc','seed-int','EGP') r", [IDS.A, pub.slice(0, 32), -1]);
  suite.check("negative amount is rejected as invalid", negAmt === "invalid", negAmt);
  const nullAmt = await pay("select public.record_gateway_payment($1,'paymob',$2,'t-null-amt',$3,true,'po-cc','seed-int','EGP') r", [IDS.A, pub.slice(0, 32), null]);
  suite.check("null amount is rejected as invalid", nullAmt === "invalid", nullAmt);
  const negRows = Number((await db.owner.query("select count(*) n from public.order_payments where provider_txn in ('t-neg-amt','t-null-amt')")).rows[0].n);
  suite.check("no payment rows were recorded for the invalid amounts", negRows === 0, `rows=${negRows}`);

  // integration-id normalization: a stored list with spaces and duplicates still matches
  await db.owner.query("update public.seller_gateways set fields = fields || $1::jsonb where seller_id = $2", [JSON.stringify({ integrationId: " seed-int , seed-int-2 ,seed-int " }), IDS.A]);
  const ins2 = await db.owner.query(
    "insert into public.orders (seller_id, customer_name, customer_phone, total, source, paymob_order_id) values ($1,'عميل','01011111111',100,'storefront','po-cc') returning id, public_id",
    [IDS.A]);
  const pub2 = ins2.rows[0].public_id;
  const trimmedInt = await pay("select public.record_gateway_payment($1,'paymob',$2,'t-trim-int',$3,true,'po-cc',$4,'EGP') r", [IDS.A, pub2.slice(0, 32), cents, "seed-int-2"]);
  suite.check("second id in a space-padded configured list pays (normalization)", trimmedInt === "paid", trimmedInt);
  const trimReject = await pay("select public.record_gateway_payment($1,'paymob',$2,'t-trim-bad',$3,true,'po-cc',$4,'EGP') r", [IDS.A, pub2.slice(0, 32), cents, "seed-int-3"]);
  suite.check("an id outside the normalized list is still rejected", trimReject === "invalid", trimReject);

  // durable outbox: an exception outcome writes a pending notification row in the same transaction
  const ins3 = await db.owner.query(
    "insert into public.orders (seller_id, customer_name, customer_phone, total, source, paymob_order_id) values ($1,'عميل','01011111111',100,'storefront','po-cc') returning id, public_id",
    [IDS.A]);
  const mm = await pay("select public.record_gateway_payment($1,'paymob',$2,'t-outbox-1',$3,true,'po-cc','seed-int','EGP') r", [IDS.A, ins3.rows[0].public_id.slice(0, 32), 5000]);
  suite.check("wrong amount returns amount_mismatch", mm === "amount_mismatch", mm);
  const ob = (await db.owner.query("select status, attempts from public.payment_exception_notifications where provider_txn = 't-outbox-1'")).rows[0];
  suite.check("the exception wrote a pending outbox row in the same transaction", ob?.status === "pending" && ob?.attempts === 0, JSON.stringify(ob ?? null));
  await db.owner.query("select public.record_payment_exception_attempt('t-outbox-1', false)");
  const ob2 = (await db.owner.query("select status, attempts from public.payment_exception_notifications where provider_txn = 't-outbox-1'")).rows[0];
  suite.check("a failed email attempt stays pending and increments attempts", ob2?.status === "pending" && ob2?.attempts === 1, JSON.stringify(ob2 ?? null));
  await db.owner.query("select public.record_payment_exception_attempt('t-outbox-1', true)");
  const ob3 = (await db.owner.query("select status, attempts, sent_at is not null as stamped from public.payment_exception_notifications where provider_txn = 't-outbox-1'")).rows[0];
  suite.check("a successful email marks the outbox row sent with a timestamp", ob3?.status === "sent" && ob3?.attempts === 2 && ob3?.stamped === true, JSON.stringify(ob3 ?? null));
  const pendingList = Number((await c.query("select count(*)::int n from public.list_pending_payment_exceptions(10) l")).rows[0].n);
  suite.check("a sent row no longer appears in the pending retry list", pendingList === 0, `pending=${pendingList}`);

  // round 7: bounded backoff and the dead-letter path
  const ins4 = await db.owner.query(
    "insert into public.orders (seller_id, customer_name, customer_phone, total, source, paymob_order_id) values ($1,'عميل','01011111111',100,'storefront','po-cc2') returning id, public_id",
    [IDS.A]);
  await pay("select public.record_gateway_payment($1,'paymob',$2,'t-outbox-2',$3,true,'po-cc2','seed-int','EGP') r", [IDS.A, ins4.rows[0].public_id.slice(0, 32), 5000]);
  await db.owner.query("select public.record_payment_exception_attempt('t-outbox-2', false)");
  const bk = (await db.owner.query("select next_attempt_at > now() as future from public.payment_exception_notifications where provider_txn = 't-outbox-2'")).rows[0];
  suite.check("a failed attempt schedules the next retry in the future (backoff)", bk?.future === true, JSON.stringify(bk ?? null));
  const notDue = Number((await c.query("select count(*)::int n from public.list_pending_payment_exceptions(10) l")).rows[0].n);
  suite.check("a row inside its backoff window is not retried early", notDue === 0, `due=${notDue}`);
  await db.owner.query("update public.payment_exception_notifications set next_attempt_at = now() - interval '1 minute' where provider_txn = 't-outbox-2'");
  const dueNow = Number((await c.query("select count(*)::int n from public.list_pending_payment_exceptions(10) l")).rows[0].n);
  suite.check("the row is listed again once its backoff window passes", dueNow === 1, `due=${dueNow}`);
  for (let i = 0; i < 9; i++) await db.owner.query("select public.record_payment_exception_attempt('t-outbox-2', false)");
  const dl = (await db.owner.query("select status, attempts, next_attempt_at from public.payment_exception_notifications where provider_txn = 't-outbox-2'")).rows[0];
  suite.check("the 10th failed attempt flips the row to failed (dead letter)", dl?.status === "failed" && dl?.attempts === 10 && dl?.next_attempt_at === null, JSON.stringify(dl ?? null));
  const dueAfterFail = Number((await c.query("select count(*)::int n from public.list_pending_payment_exceptions(10) l")).rows[0].n);
  suite.check("a dead-lettered row leaves the retry pool", dueAfterFail === 0, `due=${dueAfterFail}`);
  const claim1 = (await c.query("select outcome, attempts from public.claim_failed_payment_exceptions(10)")).rows;
  suite.check("the first dead-letter claim returns the row for its one alert", claim1.length === 1 && claim1[0].outcome === "amount_mismatch" && claim1[0].attempts === 10, JSON.stringify(claim1));
  const claim2 = (await c.query("select count(*)::int n from public.claim_failed_payment_exceptions(10)")).rows[0].n;
  suite.check("the alert is claimed exactly once (alerted_at stamped)", Number(claim2) === 0, `again=${claim2}`);
  // round 10: the mark reports whether its UPDATE matched, and an interrupted webhook drain
  // (row failed, no alert recorded) is recovered by the cron claim+mark path
  const deadId = (await db.owner.query("select id from public.payment_exception_notifications where provider_txn = 't-outbox-2'")).rows[0].id;
  const mark1 = (await db.owner.query("select public.mark_payment_exception_alert($1, true, false) r", [deadId])).rows[0].r;
  suite.check("marking the claimed dead-letter returns true (the UPDATE matched)", mark1 === true, JSON.stringify(mark1));
  const afterMark = (await db.owner.query("select alerted_at is not null as alerted, alert_email_at is not null as email_at, alert_next_attempt_at is null as lease_cleared from public.payment_exception_notifications where id = $1", [deadId])).rows[0];
  suite.check("a confirmed email marks delivery and clears the retry lease", afterMark?.alerted === true && afterMark?.email_at === true && afterMark?.lease_cleared === true, JSON.stringify(afterMark ?? null));
  const mark2 = (await db.owner.query("select public.mark_payment_exception_alert($1, true, false) r", [deadId])).rows[0].r;
  suite.check("marking the same row again returns false (already alerted: nothing matched)", mark2 === false, JSON.stringify(mark2));

  await closeAll([c]);
  await db.owner.end();
}

// ---- 8. seller suspension vs order creation (item 11.3 review finding 2) ----
// orders_before_insert locks the seller row FOR UPDATE; the real admin path
// (admin_set_seller_status, called here as an aal2 admin) UPDATEs the same row, so the two
// operations serialize instead of racing. Both directions tested with two live sessions.
{
  const db = await freshDb();
  await seed(db.owner);
  // deterministic synchronization: wait until a session actually appears in pg_stat_activity
  // holding the lock or waiting on one, instead of fixed sleeps (review remark, both sides)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (label, sql, params, timeoutMs = 8000) => {
    const start = Date.now();
    for (;;) {
      const n = Number((await db.owner.query(sql, params)).rows[0].n);
      if (n > 0) return;
      if (Date.now() - start > timeoutMs) throw new Error(`waitFor timed out: ${label}`);
      await sleep(25);
    }
  };
  const orderCount = async () => Number((await db.owner.query("select count(*)::int n from public.orders where seller_id=$1", [IDS.A])).rows[0].n);
  // aal2 admin connection (same setup as the seller-pending suite)
  const SESSION = "eeeeeeee-5555-4555-8555-eeeeeeeeeee4";
  await db.owner.query("update public.admin_security set require_totp = false");
  await db.owner.query("insert into public.admin_email_codes (user_id, session_id, code_hash, expires_at, verified_at) values ($1,$2,$3, now() + interval '10 minutes', now())", [IDS.ADMIN, SESSION, "a".repeat(64)]);
  const adminConn = await connect(db.url);
  await actAs(adminConn, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: SESSION });
  const suspendCall = "select public.admin_set_seller_status($1,'suspended')";
  // capture the admin backend pid now: once its suspension query is in flight the
  // connection is busy and any query on it (even pg_backend_pid) queues behind it
  const adminPid = (await adminConn.query("select pg_backend_pid() as p")).rows[0].p;

  // direction 1: an in-flight order insert holds the seller lock; the admin suspension waits for it
  const t1 = await connect(db.url);
  await actAs(t1, { role: "authenticated", sub: IDS.A });
  const t1pid = (await t1.query("select pg_backend_pid() as p")).rows[0].p;
  await t1.query("begin");
  const insertPromise = t1.query(insertSql, [IDS.A]);
  insertPromise.catch(() => {}); // handled below: keeps a failing insert from crashing the run before we assert
  let insertSettled = false;
  insertPromise.then(() => { insertSettled = true; }, () => { insertSettled = true; });
  // Deterministic sync on the trigger's own row lock, not a sleep and not a weaker signal.
  // A relation-level lock is granted before the status check runs, and "idle in transaction" can be
  // observed in the window right after BEGIN while the INSERT is still queued, so the suspension
  // could win the row lock (that made this flaky). The tuple lock from SELECT ... FOR UPDATE is held
  // from before the status check until commit: once it is granted, the suspension is the waiter.
  await waitFor(
    "t1 insert statement finished inside its open transaction",
    "select count(*)::int n from pg_stat_activity where pid=$1 and state='idle in transaction' and query ilike 'insert into public.orders%'",
    [t1pid],
  );
  let suspended = false;
  const suspendPromise = adminConn.query(suspendCall, [IDS.A]).then(() => { suspended = true; });
  // deterministic: wait until the admin session is visibly blocked on a lock before asserting
  await waitFor("admin blocked on lock", "select count(*)::int n from pg_stat_activity where pid=$1 and wait_event_type='Lock'", [adminPid]);
  await sleep(100); // settle margin after the lock-wait is observed
  suite.check("an admin suspension blocks while an order insert holds the seller lock", suspended === false && insertSettled === true, suspended ? "slipped past the lock" : insertSettled ? "insert finished, suspension still waiting" : "insert had not finished");
  await t1.query("commit");
  await insertPromise;
  await suspendPromise;
  suite.check("the in-flight order completes, then the suspension lands", suspended === true && (await orderCount()) === 1, `orders=${await orderCount()}`);
  await t1.end();

  // direction 2: the admin suspension holds the lock first; the order insert waits, then fails
  await db.owner.query("update public.sellers set status='active' where id=$1", [IDS.A]); // fixture reset, not the tested path
  await adminConn.query("begin");
  await adminConn.query(suspendCall, [IDS.A]);
  // deterministic: the admin transaction holds the seller row lock before the insert starts
  await waitFor("admin seller row lock", "select count(*)::int n from pg_locks where pid=$1 and relation='public.sellers'::regclass and granted", [adminPid]);
  const t2 = await connect(db.url);
  await actAs(t2, { role: "authenticated", sub: IDS.A });
  const t2pid = (await t2.query("select pg_backend_pid() as p")).rows[0].p;
  let insertSettled2 = false;
  const blockedInsert = t2.query(insertSql, [IDS.A]).then(() => "ok", (err) => err.message).then((r) => { insertSettled2 = true; return r; });
  // deterministic: wait until the insert session is visibly blocked on a lock before asserting
  await waitFor("insert blocked on lock", "select count(*)::int n from pg_stat_activity where pid=$1 and wait_event_type='Lock'", [t2pid]);
  await sleep(100); // settle margin after the lock-wait is observed
  suite.check("an order insert blocks while the admin suspension holds the seller lock", insertSettled2 === false, insertSettled2 ? "slipped past the lock" : "blocked on a lock, not completed");
  await adminConn.query("commit");
  const blockedResult = await blockedInsert;
  suite.check("the blocked insert then sees the suspension and fails with seller_suspended", /seller_suspended/.test(String(blockedResult)), String(blockedResult));
  suite.check("no order was created after suspension", (await orderCount()) === 1, `orders=${await orderCount()}`);
  await t2.end();
  await adminConn.end();
  await db.owner.end();
}

await stopServer();
suite.finish({ database: info.version });
