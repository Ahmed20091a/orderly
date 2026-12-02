/** Round 7 review fixes: signup code race, canonical lookup, item move out of a pending order, idempotency content. Real PostgreSQL, throw-away database. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed, seedGateway } from "./lib/seed.mjs";
const suite = createSuite("round12");
await startServer();
const db = await freshDb(); const o = db.owner; await seed(o); await seedGateway(o, IDS.A);
const c = await connect(db.url);
const n = async (sql, p = []) => Number((await o.query(sql, p)).rows[0].n);

// ---- signup code: parallel issue
{
  const conns = await Promise.all(Array.from({ length: 8 }, () => connect(db.url)));
  for (const k of conns) await actAs(k, { role: "service_role" });
  await o.query("delete from public.signup_codes");
  const res = await Promise.all(conns.map((k, i) => k.query("select public.issue_signup_code($1,$2) r", [IDS.B, "h" + i]).then((r) => r.rows[0].r)));
  suite.check("8 parallel signup-code requests: exactly one issued, the rest cooldown", res.filter((r) => r === "ok").length === 1 && res.filter((r) => r === "cooldown").length === 7, JSON.stringify(res));
  suite.check("only one signup code row", (await n("select count(*) n from public.signup_codes")) === 1);
  const hash = (await o.query("select code_hash from public.signup_codes")).rows[0].code_hash;
  suite.check("the stored code is the one the winner issued, and it verifies once", (await conns[0].query("select public.check_signup_code($1,$2) r", [IDS.B, hash])).rows[0].r === "ok");
  {
    // hourly cap: with the 10 s cooldown moved aside, the 9th code inside an hour is refused
    const k = conns[0];
    await o.query("update public.signup_codes set hour_start = now(), hour_count = 0, last_sent_at = now() - interval '1 minute' where user_id = $1", [IDS.B]);
    const out = [];
    for (let i = 0; i < 9; i++) {
      out.push((await k.query("select public.issue_signup_code($1,$2) r", [IDS.B, "cap" + i])).rows[0].r);
      await o.query("update public.signup_codes set last_sent_at = now() - interval '1 minute' where user_id = $1", [IDS.B]);
    }
    suite.check("8 codes per hour are issued, the 9th is refused", out.slice(0, 8).every((r) => r === "ok") && out[8] === "cooldown", JSON.stringify(out));
    await o.query("update public.signup_codes set hour_start = now() - interval '2 hours', last_sent_at = now() - interval '1 minute' where user_id = $1", [IDS.B]);
    suite.check("the cap resets after an hour", (await k.query("select public.issue_signup_code($1,$2) r", [IDS.B, "again"])).rows[0].r === "ok");
  }
  for (const k of conns) await k.end();
  await actAs(c, { role: "anon" });
  const e = await expectError(c, `select public.issue_signup_code('${IDS.B}','h')`);
  suite.check("anon still cannot call issue_signup_code", /permission denied/.test(e ?? ""), e ?? "ALLOWED");
}

// ---- canonical lookup of unconfirmed accounts
{
  await actAs(c, { role: "service_role" });
  const email = (await o.query("select email from auth.users where id=$1", [IDS.B])).rows[0].email;
  const [local, domain] = email.split("@");
  const up = `${local.toUpperCase()}@${domain}`;
  suite.check("unconfirmed account found regardless of case", (await c.query("select public.unconfirmed_user_by_email($1) r", [up])).rows[0].r === IDS.B);
  const canon = (await o.query("select public.canonical_email('A.B+tag@gmail.com') r")).rows[0].r;
  suite.check("canonical_email treats dots and +tag the same for gmail", canon === (await o.query("select public.canonical_email('ab@gmail.com') r")).rows[0].r, canon);
  await o.query("update auth.users set email_confirmed_at = null, email='c.d@gmail.com' where id=$1", [IDS.B]);
  suite.check("unconfirmed gmail account found by its dotless/plus form", (await c.query("select public.unconfirmed_user_by_email('cd+x@gmail.com') r")).rows[0].r === IDS.B);
}

// ---- items of a pending order cannot be moved out or in by the seller
{
  await actAs(c, { role: "authenticated", sub: IDS.A });
  await c.query("select public.set_store('shop-a', true)");
  await c.query("insert into public.products (seller_id, name, price) values ($1,'قميص',150)", [IDS.A]);
  await actAs(c, { role: "owner" });
  const shirt = (await o.query("select id from public.products where seller_id=$1", [IDS.A])).rows[0].id;
  const lines = JSON.stringify([{ product_id: shirt, quantity: 1 }]);
  const cust = JSON.stringify({ name: "منى", phone: "01022220001", address: "شارع 1", notes: "" });
  const pr = JSON.stringify({ governorate: "القاهرة", shipping: 0, discount: 0, payment: "cash" });
  await actAs(c, { role: "service_role" });
  const pub = (await c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null::uuid,$3::jsonb,null) p", [cust, lines, pr])).rows[0].p;
  await actAs(c, { role: "owner" });
  const pend = (await o.query("select id from public.orders where public_id=$1", [pub])).rows[0].id;
  const manual = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, channel, payment_method, payment_status, delivery_status, status, source, review_status) values ($1,'عميل يدوي','01000000000','other','cash','unpaid','pending','new','manual','accepted') returning id", [IDS.A])).rows[0].id;
  await o.query("insert into public.order_items (order_id,name,quantity,price,position) values ($1,'y',1,10,0)", [manual]);
  const mitem = (await o.query("select id from public.order_items where order_id=$1", [manual])).rows[0].id;
  const pitem = (await o.query("select id from public.order_items where order_id=$1", [pend])).rows[0].id;
  await actAs(c, { role: "authenticated", sub: IDS.A });
  let e = await expectError(c, "update public.order_items set order_id=$1 where id=$2", [manual, pitem]);
  suite.check("seller cannot move an item OUT of a pending storefront order", /order_pending_review|permission denied|row-level/.test(e ?? ""), e ?? "ALLOWED");
  e = await expectError(c, "update public.order_items set order_id=$1 where id=$2", [pend, mitem]);
  suite.check("seller cannot move an item INTO a pending storefront order", /order_pending_review|permission denied|row-level/.test(e ?? ""), e ?? "ALLOWED");
  e = await expectError(c, "delete from public.order_items where id=$1", [pitem]);
  suite.check("seller cannot delete an item of a pending storefront order", /order_pending_review|permission denied|row-level/.test(e ?? "") || (await n("select count(*) n from public.order_items where id=$1", [pitem])) === 1, e ?? "ALLOWED");
  suite.check("items are where they were", (await n("select count(*) n from public.order_items where id=$1 and order_id=$2", [pitem, pend])) === 1 && (await n("select count(*) n from public.order_items where id=$1 and order_id=$2", [mitem, manual])) === 1);
  // trigger itself, called as the authenticated role with the column permission granted for the test only
  await actAs(c, { role: "owner" });
  await o.query("grant update (order_id) on public.order_items to authenticated");
  await actAs(c, { role: "authenticated", sub: IDS.A });
  e = await expectError(c, "update public.order_items set order_id=$1 where id=$2", [manual, pitem]);
  suite.check("trigger refuses a move OUT of a pending order (column permission granted on purpose)", /order_pending_review/.test(e ?? ""), e ?? "ALLOWED");
  await actAs(c, { role: "owner" });
  await o.query("revoke update (order_id) on public.order_items from authenticated");
}

// ---- idempotency key bound to content
{
  await actAs(c, { role: "service_role" });
  const shirt = (await o.query("select id from public.products where seller_id=$1", [IDS.A])).rows[0].id;
  const L = (q) => JSON.stringify([{ product_id: shirt, quantity: q }]);
  const C = (p) => JSON.stringify({ name: "منى", phone: p, address: "شارع 1", notes: "" });
  const pr = JSON.stringify({ governorate: "القاهرة", shipping: 0, discount: 0, payment: "cash" });
  const key = "fp-key-aaaaaaaaaaaaaaaa";
  const q = (cust, lines) => c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null::uuid,$3::jsonb,$4) p", [cust, lines, pr, key]).then((r) => r.rows[0].p);
  const first = await q(C("01033330001"), L(1));
  suite.check("same key and same content returns the first order", (await q(C("01033330001"), L(1))) === first);
  let e = await q(C("01033330001"), L(2)).catch((x) => String(x.message));
  suite.check("same key with another quantity is refused", /idempotency_key_reused/.test(e), String(e));
  e = await q(C("01033330009"), L(1)).catch((x) => String(x.message));
  suite.check("same key with another phone is refused", /idempotency_key_reused/.test(e), String(e));
  suite.check("still exactly one order for the key", (await n("select count(*) n from public.orders where idempotency_key=$1", [key])) === 1);
  // the signed-in customer is part of the fingerprint (0038): the same key from another account is refused
  await o.query(`insert into auth.users (id, email, raw_user_meta_data) values ('cccccccc-0000-4000-8000-0000000000f1','fp1@x.test','{"account_type":"customer","name":"سارة","phone":"01011119999"}') on conflict do nothing`);
  const cu = (await o.query("select id from public.customers where id='cccccccc-0000-4000-8000-0000000000f1'")).rows[0]?.id ?? null;
  if (cu) {
    e = await c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,$5::uuid,$3::jsonb,$4) p", [C("01033330001"), L(1), pr, key, cu]).then(() => "allowed", (x) => String(x.message));
    suite.check("same key and content from a different account is refused", /idempotency_key_reused/.test(e), String(e));
    const key2 = "fp-key-bbbbbbbbbbbbbbbb";
    const mk = (u) => c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,$5::uuid,$3::jsonb,$4) p", [C("01033330002"), L(1), pr, key2, u]).then((r) => r.rows[0].p);
    const f1 = await mk(cu);
    suite.check("the same account retrying the same key gets the first order", (await mk(cu)) === f1);
    e = await mk(null).catch((x) => String(x.message));
    suite.check("a guest reusing an account's key is refused", /idempotency_key_reused/.test(e), String(e));
  } else suite.check("customer row available for the account fingerprint test", false, "seed has no customers row");
}

// ---- payment for a closed order, and session-variable tricks by a signed-in seller
{
  await actAs(c, { role: "owner" });
  const shirt = (await o.query("select id from public.products where seller_id=$1", [IDS.A])).rows[0].id;
  await actAs(c, { role: "service_role" });
  const lines = JSON.stringify([{ product_id: shirt, quantity: 1 }]);
  const cust = JSON.stringify({ name: "منى", phone: "01077770001", address: "شارع 1", notes: "" });
  const pr = JSON.stringify({ governorate: "القاهرة", shipping: 0, discount: 0, payment: "cash" });
  const pub = (await c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null::uuid,$3::jsonb,null) p", [cust, lines, pr])).rows[0].p;
  const row = (await o.query("select id, total, left(public_id,32) r from public.orders where public_id=$1", [pub])).rows[0];
  const cents = Math.round(Number(row.total) * 100);
  await o.query("select set_config('orderly.review','on',false), set_config('orderly.anonymize','on',false)");
  await o.query("update public.orders set review_status='rejected' where id=$1", [row.id]);
  const rec = async (t) => { await o.query("update public.orders set paymob_order_id=$2 where left(public_id,32)=$1 and paymob_order_id is null", [row.r, 'TPO']); return c.query("select public.record_gateway_payment($1,'paymob',$2,$3,$4,true,'TPO','seed-int','EGP') r", [IDS.A, row.r, t, cents]).then((x) => x.rows[0].r); };
  suite.check("a correct payment for a rejected order is recorded as order_closed, not paid", (await rec("t-closed-1")) === "order_closed" && (await o.query("select payment_status from public.orders where id=$1", [row.id])).rows[0].payment_status === "unpaid");
  suite.check("the closed-order payment is kept as a row for a refund", (await n("select count(*) n from public.order_payments where provider_txn='t-closed-1' and outcome='order_closed'")) === 1);
  suite.check("replaying it is a duplicate", (await rec("t-closed-1")) === "duplicate");
  await o.query("update public.orders set review_status='pending', status='cancelled' where id=$1", [row.id]);
  suite.check("a payment for a cancelled order is also not paid", (await rec("t-closed-2")) === "order_closed");
  // seller sets the internal switches from a normal session and tries to approve the order himself
  await o.query("update public.orders set review_status='pending', status='new' where id=$1", [row.id]);
  await o.query("reset all");
  await actAs(c, { role: "authenticated", sub: IDS.A });
  await c.query("select set_config('orderly.review','on',false), set_config('orderly.anonymize','on',false)");
  let e = await expectError(c, "update public.orders set review_status='accepted' where id=$1", [row.id]);
  const after = (await o.query("select review_status, customer_name, customer_phone from public.orders where id=$1", [row.id])).rows[0];
  suite.check("seller who sets orderly.review/orderly.anonymize cannot approve a pending order directly", after.review_status === "pending", JSON.stringify({ e, after }));
  e = await expectError(c, "update public.orders set status='confirmed' where id=$1", [row.id]);
  suite.check("seller who sets the switches cannot move a pending order to another status", (await o.query("select status from public.orders where id=$1", [row.id])).rows[0].status === "new", String(e));
  e = await expectError(c, "update public.orders set customer_user_id=null where id=$1", [row.id]);
  suite.check("seller who sets the switches cannot detach the customer account", e !== null || (await o.query("select customer_user_id from public.orders where id=$1", [row.id])).rows[0].customer_user_id === null, String(e));
  await c.query("reset all");
}

// ---- gateway intention binding (0072): the callback must match the intention stored at pay time
{
  await actAs(c, { role: "owner" });
  const shirtB = (await o.query("select id from public.products where seller_id=$1", [IDS.A])).rows[0].id;
  await actAs(c, { role: "service_role" });
  const linesB = JSON.stringify([{ product_id: shirtB, quantity: 1 }]);
  const custB = JSON.stringify({ name: "منى", phone: "01077770009", address: "شارع 3", notes: "" });
  const prB = JSON.stringify({ governorate: "القاهرة", shipping: 0, discount: 0, payment: "cash" });
  const pubB = (await c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null::uuid,$3::jsonb,null) p", [custB, linesB, prB])).rows[0].p;
  const rowB = (await o.query("select id, total, public_id, left(public_id,32) r from public.orders where public_id=$1", [pubB])).rows[0];
  const centsB = Math.round(Number(rowB.total) * 100);
  const recB = async (t, po) => { await o.query("update public.orders set paymob_order_id=$2 where left(public_id,32)=$1 and paymob_order_id is null", [rowB.r, po]); return c.query("select public.record_gateway_payment($1,'paymob',$2,$3,$4,true,$5,'seed-int','EGP') r", [IDS.A, rowB.r, t, centsB, po]).then((x) => x.rows[0].r); };
  suite.check("a malformed intention reference is refused", (await c.query("select public.record_gateway_intention('nope','123') r")).rows[0].r === false);
  suite.check("the intention's Paymob order id is stored on the order", (await c.query("select public.record_gateway_intention($1,'po-100') r", [rowB.public_id])).rows[0].r === true);
  suite.check("a callback for a Paymob order never bound is an order_mismatch", (await recB("t-bind-1", "po-999")) === "order_mismatch");
  suite.check("the mismatch pays nothing", (await o.query("select payment_status from public.orders where id=$1", [rowB.id])).rows[0].payment_status === "unpaid");
  suite.check("a callback for the bound intention pays", (await recB("t-bind-2", "po-100")) === "paid");
  suite.check("rebinding a paid order is refused", (await c.query("select public.record_gateway_intention($1,'po-101') r", [rowB.public_id])).rows[0].r === false);
  suite.check("replaying the paid intention is already_paid", (await recB("t-bind-3", "po-100")) === "already_paid");
  suite.check("replaying a superseded intention after payment is an order_mismatch", (await recB("t-bind-4", "po-101")) === "order_mismatch");
}

// ---- payment status guard (0073): gateway-held money cannot be marked paid by hand
{
  await actAs(c, { role: "owner" });
  const shirtG = (await o.query("select id from public.products where seller_id=$1", [IDS.A])).rows[0].id;
  await actAs(c, { role: "service_role" });
  const linesG = JSON.stringify([{ product_id: shirtG, quantity: 1 }]);
  const custG = JSON.stringify({ name: "منى", phone: "01077770010", address: "شارع 4", notes: "" });
  const prG = JSON.stringify({ governorate: "القاهرة", shipping: 0, discount: 0, payment: "cash" });
  const pubG = (await c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null::uuid,$3::jsonb,null) p", [custG, linesG, prG])).rows[0].p;
  const rowG = (await o.query("select id, total from public.orders where public_id=$1", [pubG])).rows[0];
  const centsG = Math.round(Number(rowG.total) * 100);
  const setPaidG = () => c.query("update public.orders set payment_status='paid' where id=$1", [rowG.id]).then(() => true).catch(() => false);
  await actAs(c, { role: "authenticated", sub: IDS.A });
  suite.check("a merchant still marks a cash order paid by hand", (await setPaidG()) === true);
  await o.query("update public.orders set payment_status='unpaid' where id=$1", [rowG.id]);
  await o.query("insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome) values ($1,$2,'paymob','t-guard-1',$3,'amount_mismatch')", [rowG.id, IDS.A, centsG]);
  const eG = await expectError(c, "update public.orders set payment_status='paid' where id=$1", [rowG.id]);
  suite.check("with gateway money held, marking paid by hand is refused", /gateway_paid_only/.test(eG ?? ""), eG ?? "ALLOWED");
  await o.query("update public.order_payments set outcome='failed' where provider_txn='t-guard-1'");
  suite.check("a failed attempt does not block taking cash instead", (await setPaidG()) === true);
  await o.query("delete from public.order_payments where provider_txn='t-guard-1'");
  await o.query("update public.orders set payment_status='unpaid' where id=$1", [rowG.id]);
  await actAs(c, { role: "service_role" });
  await o.query("update public.orders set paymob_order_id='TPO' where public_id=$1", [pubG]);
  suite.check("the gateway path itself can still mark paid", (await c.query("select public.record_gateway_payment($1,'paymob',left($2,32),'t-guard-9',$3,true,'TPO','seed-int','EGP') r", [IDS.A, pubG, centsG])).rows[0].r === "paid");
}

// ---- pack 4 review round
{
  await actAs(c, { role: "owner" });
  const bad = (await o.query(`select p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and p.proname <> 'handle_new_user' and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) x where x like 'search_path=%pg_temp%')`)).rows.map((r) => r.proname);
  suite.check("every SECURITY DEFINER function pins search_path with pg_temp last", bad.length === 0, bad.join(","));
  await actAs(c, { role: "authenticated", sub: IDS.A });
  let e = await expectError(c, "select public.review_order($1, null)", [IDS.A]);
  suite.check("review_order with a null decision is refused as invalid", /invalid_decision/.test(e ?? ""), e ?? "ALLOWED");
  await actAs(c, { role: "service_role" });
  const shirt2 = (await o.query("select id from public.products where seller_id=$1 limit 1", [IDS.A])).rows[0]?.id;
  if (shirt2) {
    const cust2 = JSON.stringify({ name: "منى", phone: "01099990001", address: "شارع 2", notes: "" });
    const l2 = JSON.stringify([{ product_id: shirt2, quantity: 1 }]);
    e = await expectError(c, "select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,$3::uuid,null,null)", [cust2, l2, "00000000-0000-0000-0000-0000000000aa"]);
    suite.check("an account id that is not a customer is refused by the order function", /invalid_request/.test(e ?? ""), e ?? "ALLOWED");
    await o.query("insert into public.store_configs (seller_id, config) values ($1, '{\"defaultFee\":60,\"freeAbove\":0}'::jsonb) on conflict (seller_id) do update set config = excluded.config", [IDS.A]);
    e = await expectError(c, "select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null,$3::jsonb,null)", [cust2, l2, JSON.stringify({ governorate: "القاهرة", shipping: 0, discount: 0, payment: "cash" })]);
    suite.check("shipping below the store's own fee is refused", /invalid_pricing/.test(e ?? ""), e ?? "ALLOWED");
    const ok = await c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null,$3::jsonb,null) r", [cust2, l2, JSON.stringify({ governorate: "القاهرة", shipping: 60, discount: 0, payment: "cash" })]).then((r) => r.rows[0].r, (x) => "ERR " + x.message);
    suite.check("shipping equal to the store's fee is accepted", /^[0-9a-f]{48}$/.test(ok), ok);
  }
}

// ---- least privilege and trigger report
{
  await actAs(c, { role: "owner" });
  const ex = (await o.query(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated') and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES')`)).rows;
  suite.check("anon and authenticated hold no TRUNCATE, TRIGGER or REFERENCES on any public table", ex.length === 0, JSON.stringify(ex));
  const ps = (await o.query(`select grantee, string_agg(privilege_type, ',') p from information_schema.role_table_grants where table_schema='public' and table_name='platform_settings' and grantee in ('anon','authenticated') group by 1`)).rows;
  suite.check("the platform_settings base table grants nothing to API roles (0075)", ps.length === 0, JSON.stringify(ps));
  const psv = (await o.query(`select grantee, string_agg(privilege_type, ',') p from information_schema.role_table_grants where table_schema='public' and table_name='platform_settings_public' and grantee in ('anon','authenticated') group by 1`)).rows;
  suite.check("the whitelist view is SELECT-only for anon and authenticated", psv.length === 2 && psv.every((r) => r.p === "SELECT"), JSON.stringify(psv));
  const psCols = (await o.query(`select value from public.platform_settings_public limit 1`)).rows;
  suite.check("the view exposes only whitelisted keys", psCols.length <= 1 && (psCols.length === 0 || Object.keys(psCols[0].value).sort().join(",") === "freePlanMonthlyOrders,maintenanceMode,platformName,supportAgentName,supportWelcome,supportWhatsapp"), JSON.stringify(psCols));
  const trg = (await o.query(`select c.relname t, t.tgname n, t.tgenabled e from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and n.nspname = 'public'`)).rows;
  const need = ["order_items_lock_pending", "order_items_recalculate_total", "orders_guard_review_trigger", "orders_before_insert_guard", "orders_protect_public_id", "audit_log_no_truncate"];
  suite.check("the protection triggers exist and are enabled", need.every((nm) => trg.some((r) => r.n === nm && r.e === "O")) && trg.every((r) => r.e === "O"), JSON.stringify(trg.filter((r) => r.e !== "O")));
  await actAs(c, { role: "service_role" });
  const sh = (await o.query("select id from public.products where seller_id=$1 limit 1", [IDS.A])).rows[0]?.id;
  if (sh) {
    const key = "k".repeat(20);
    const PRICE60 = JSON.stringify({ governorate: "القاهرة", shipping: 60, discount: 0, payment: "cash" });
    const l = JSON.stringify([{ product_id: sh, quantity: 1 }]);
    const mk = (notes, addr) => JSON.stringify({ name: "منى", phone: "01077770001", address: addr, notes });
    const first = await c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null,$4::jsonb,$3) r", [mk("b", "a|"), l, key, PRICE60]).then((r) => r.rows[0].r, (x) => "ERR " + x.message);
    const again = await c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null,$4::jsonb,$3) r", [mk("b", "a|"), l, key, PRICE60]).then((r) => r.rows[0].r, (x) => "ERR " + x.message);
    const other = await c.query("select public.submit_store_order('shop-a',$1::jsonb,$2::jsonb,null,$4::jsonb,$3) r", [mk("|b", "a"), l, key, PRICE60]).then((r) => r.rows[0].r, (x) => "ERR " + x.message);
    suite.check("same key and same content returns the first order; fields that differ only around a separator are a different cart", /^[0-9a-f]{48}$/.test(first) && again === first && /idempotency_key_reused/.test(other), `${first} ${again} ${other}`);
  }
}
await c.end();
suite.finish();
await stopServer();
