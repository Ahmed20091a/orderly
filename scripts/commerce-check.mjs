/** Commerce safety: coupon limits and expiry, duplicate-submit key, customer anonymization. Real PostgreSQL, throw-away database. */
import { startServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("commerce");
await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const asA = () => actAs(c, { role: "authenticated", sub: IDS.A });
const asService = () => actAs(c, { role: "service_role" });
const asAnon = () => actAs(c, { role: "anon" });
const asOwner = () => actAs(c, { role: "owner" });
const n = async (sql, p = []) => Number((await o.query(sql, p)).rows[0].n);

await asA();
await c.query("select public.set_store('shop-a', true)");
await c.query("insert into public.products (seller_id, name, price) values ($1,'قميص',150)", [IDS.A]);
await asOwner();
const shirt = (await o.query("select id from public.products where seller_id=$1", [IDS.A])).rows[0].id;
const lines = JSON.stringify([{ product_id: shirt, quantity: 1 }]);
const cust = (phone) => JSON.stringify({ name: "منى", phone, address: "شارع 1", notes: "" });
const price = (extra = {}) => JSON.stringify({ governorate: "القاهرة", shipping: 0, discount: 15, coupon: "SAVE10", payment: "cash", ...extra });
// the order function reads the coupon from the store's saved settings, so each case saves the coupon it is about to use
const cfgFor = async (pr) => {
  const p = JSON.parse(pr);
  const coupons = p.coupon ? [{ code: p.coupon, kind: "fixed", value: 15, minSubtotal: 0, active: true, maxUses: p.coupon_max_uses ?? 0, perPhone: p.coupon_per_phone ?? 0, expiresAt: p.coupon_expires ? p.coupon_expires.slice(0, 10) : "" }] : [];
  await o.query("insert into public.store_configs (seller_id, config) values ($1, $2::jsonb) on conflict (seller_id) do update set config = excluded.config", [IDS.A, JSON.stringify({ coupons })]);
};
const submit = async (phone, pr, idem = null, user = null) => { await cfgFor(pr);
  return expectError(c, "select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, $3::uuid, $4::jsonb, $5) as pub", [cust(phone), lines, user, pr, idem]); };
const run = async (phone, pr, idem = null, user = null) => {
  await cfgFor(pr);
  await asService();
  try {
    return (await c.query("select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, $3::uuid, $4::jsonb, $5) as pub", [cust(phone), lines, user, pr, idem])).rows[0].pub;
  } finally {
    await asOwner();
  }
};

// ---- coupon usage limit (total)
await asService();
let e = await submit("01011110001", price({ coupon_max_uses: 2 }));
suite.check("coupon use 1 of 2 accepted", e === null, e ?? "");
e = await submit("01011110002", price({ coupon_max_uses: 2 }));
suite.check("coupon use 2 of 2 accepted", e === null, e ?? "");
e = await submit("01011110003", price({ coupon_max_uses: 2 }));
suite.check("coupon use 3 of 2 refused: coupon_exhausted", /coupon_exhausted/.test(e ?? ""), e ?? "");
suite.check("the refused order was not stored and no use was recorded", (await n("select count(*) n from public.orders where customer_phone='01011110003'")) === 0 && (await n("select count(*) n from public.coupon_uses")) === 2);
await asOwner();
// a rejected order gives its use back
const first = (await o.query("select id from public.orders where customer_phone='01011110001'")).rows[0].id;
await asA();
await c.query("select public.review_order($1,'reject')", [first]);
await asService();
e = await submit("01011110004", price({ coupon_max_uses: 2 }));
suite.check("rejecting an order gives its coupon use back", e === null, e ?? "");

// ---- per phone limit
e = await submit("01022220001", price({ coupon: "ONCE", coupon_per_phone: 1 }));
suite.check("per-customer limit: first use ok", e === null, e ?? "");
e = await submit("+20 102 222 0001", price({ coupon: "ONCE", coupon_per_phone: 1 }));
suite.check("per-customer limit: same phone in another format refused: coupon_already_used", /coupon_already_used/.test(e ?? ""), e ?? "");
e = await submit("01022220002", price({ coupon: "ONCE", coupon_per_phone: 1 }));
suite.check("per-customer limit: a different phone can still use it", e === null, e ?? "");

// ---- expiry
e = await submit("01033330001", price({ coupon: "OLD", coupon_expires: "2020-01-01T00:00:00Z" }));
suite.check("expired coupon refused: coupon_expired", /coupon_expired/.test(e ?? ""), e ?? "");
e = await submit("01033330002", price({ coupon: "NEW", coupon_expires: "2999-01-01T00:00:00Z" }));
suite.check("coupon with a future expiry accepted", e === null, e ?? "");
e = await submit("01033330003", price({ coupon: "BAD", coupon_max_uses: -1 }));
suite.check("negative limits are rejected: invalid_pricing", /invalid_pricing/.test(e ?? ""), e ?? "");

// ---- concurrency: 12 parallel uses of a coupon limited to 3
await cfgFor(price({ coupon: "RACE", coupon_max_uses: 3 }));
const clients = await Promise.all(Array.from({ length: 12 }, async () => { const x = await connect(db.url); await actAs(x, { role: "service_role" }); return x; }));
const results = await Promise.all(clients.map(async (x, i) => {
  try {
    await x.query("select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null::uuid, $3::jsonb, null)", [cust(`0105000${String(i).padStart(4, "0")}`), lines, price({ coupon: "RACE", coupon_max_uses: 3 })]);
    return "ok";
  } catch (err) { return err.message; }
}));
suite.check("12 parallel uses of a coupon limited to 3: exactly 3 succeed", results.filter((r) => r === "ok").length === 3, JSON.stringify(results.filter((r) => r !== "ok").slice(0, 2)));
suite.check("every refusal was coupon_exhausted or a store guard, nothing else", results.every((r) => r === "ok" || /coupon_exhausted|too_many|store_busy|phone_daily/.test(r)));
await Promise.all(clients.map((x) => x.end()));

// ---- idempotency key
const key = "abcd1234abcd1234abcd1234";
const p1 = await run("01044440001", price({ coupon: undefined, discount: 0 }), key);
const p2 = await run("01044440001", price({ coupon: undefined, discount: 0 }), key);
suite.check("same key twice returns the same order number", p1 === p2 && typeof p1 === "string", `${p1} ${p2}`);
suite.check("and only one order exists", (await n("select count(*) n from public.orders where idempotency_key=$1", [key])) === 1);
const p3 = await run("01044440002", price({ coupon: undefined, discount: 0 }), "zzzz1234zzzz1234zzzz1234");
suite.check("a different key creates a new order", p3 !== p1);
e = await submit("01044440003", price({ coupon: undefined, discount: 0 }), "short");
suite.check("a malformed key is refused", /invalid_request/.test(e ?? ""), e ?? "");
// double click: 10 parallel submits with one key
const clients2 = await Promise.all(Array.from({ length: 10 }, async () => { const x = await connect(db.url); await actAs(x, { role: "service_role" }); return x; }));
const dk = "dbl-click-key-0000000000";
const dres = await Promise.all(clients2.map(async (x) => {
  try { return (await x.query("select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null::uuid, $3::jsonb, $4) as pub", [cust("01044441111"), lines, price({ coupon: undefined, discount: 0 }), dk])).rows[0].pub; } catch (err) { return "ERR " + err.message; }
}));
suite.check("10 parallel submits with one key: one order, all callers get the same number", new Set(dres).size === 1 && !String(dres[0]).startsWith("ERR") && (await n("select count(*) n from public.orders where idempotency_key=$1", [dk])) === 1, JSON.stringify([...new Set(dres)]));
await Promise.all(clients2.map((x) => x.end()));
await asAnon();
e = await submit("01044440009", price(), null);
suite.check("anon cannot call submit_store_order", /permission denied/.test(e ?? ""), e ?? "");
await asOwner();
e = await expectError(c, "select 1 from public.coupon_uses");
await actAs(c, { role: "authenticated", sub: IDS.A });
e = await expectError(c, "select count(*) from public.coupon_uses");
suite.check("sellers cannot read coupon_uses directly", /permission denied/.test(e ?? ""), e ?? "");

// ---- customer anonymization
await asOwner();
const U = "99999999-9999-4999-8999-999999999999";
const U2 = "88888888-8888-4888-8888-888888888888";
await o.query("insert into auth.users (id, email) values ($1,'c1@example.com'),($2,'c2@example.com')", [U, U2]);
await o.query("insert into public.customers (id, email, name, phone) values ($1,'c1@example.com','منى','01099990001'),($2,'c2@example.com','كريم','01099990002') on conflict do nothing", [U, U2]).catch(async (er) => { console.log("customers insert:", er.message); });
const mine = await run("01099990001", price({ coupon: undefined, discount: 0 }), null, U);
const other = await run("01099990002", price({ coupon: undefined, discount: 0 }), null, U2);
const before = (await o.query("select count(*)::int n, coalesce(sum(shipping_fee+discount),0)::int s from public.orders")).rows[0];
let blocked = await expectError(c, "delete from auth.users where id=$1", [U]);
await asOwner();
suite.check("deleting the auth user directly is still blocked while orders link to it (old policy kept as the safety net)", blocked !== null, blocked ?? "deleted");
await asAnon();
e = await expectError(c, "select public.anonymize_customer($1)", [U]);
suite.check("anon cannot anonymize", /permission denied/.test(e ?? ""), e ?? "");
await actAs(c, { role: "authenticated", sub: IDS.A });
e = await expectError(c, "select public.anonymize_customer($1)", [U]);
suite.check("a logged-in user cannot call anonymize_customer", /permission denied/.test(e ?? ""), e ?? "");
await asService();
const k = (await c.query("select public.anonymize_customer($1) n", [U])).rows[0].n;
await asOwner();
suite.check("anonymize touches exactly that customer's order", k === 1);
const row = (await o.query("select customer_name, customer_phone, customer_address, notes, customer_user_id, status, review_status from public.orders where public_id=$1", [mine])).rows[0];
suite.check("name, phone, address and notes are blanked, link removed, status kept", row.customer_name === "عميل محذوف" && row.customer_phone === "00000000" && row.customer_address === null && row.notes === null && row.customer_user_id === null && row.status === "new" && row.review_status === "pending", JSON.stringify(row));
const oth = (await o.query("select customer_name, customer_phone, customer_user_id from public.orders where public_id=$1", [other])).rows[0];
suite.check("another customer's order is untouched", oth.customer_name === "منى" && oth.customer_phone === "01099990002" && oth.customer_user_id === U2);
const after = (await o.query("select count(*)::int n, coalesce(sum(shipping_fee+discount),0)::int s from public.orders")).rows[0];
suite.check("no order was deleted and totals are unchanged", after.n === before.n && after.s === before.s);
suite.check("the customer profile row is gone", (await n("select count(*) n from public.customers where id=$1", [U])) === 0);
const del = await expectError(c, "delete from auth.users where id=$1", [U]);
suite.check("the account can now be deleted", del === null, del ?? "");
await asOwner();
const e2 = await expectError(c, "update public.orders set customer_user_id = null where customer_user_id is not null");
suite.check("outside anonymize_customer the customer link still cannot be edited", /order_field_locked/.test(e2 ?? ""), e2 ?? "");

// ---- the order function re-checks the discount and coupon against the saved settings (0030)
await o.query("insert into public.store_configs (seller_id, config) values ($1, $2::jsonb) on conflict (seller_id) do update set config = excluded.config", [IDS.A, JSON.stringify({ coupons: [{ code: "TEN", kind: "percent", value: 10, minSubtotal: 0, active: true, maxUses: 0, perPhone: 0, expiresAt: "" }, { code: "OFF", kind: "percent", value: 50, minSubtotal: 0, active: false, maxUses: 0, perPhone: 0, expiresAt: "" }] })]);
await asService();
e = await expectError(c, "select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null::uuid, $3::jsonb, null)", [cust("01077770001"), lines, price({ coupon: undefined, discount: 15 })]);
suite.check("a discount with no offer behind it is refused", /invalid_pricing/.test(e ?? ""), e ?? "");
e = await expectError(c, "select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null::uuid, $3::jsonb, null)", [cust("01077770002"), lines, price({ coupon: "NOPE", discount: 15 })]);
suite.check("a coupon that is not in the store settings is refused", /invalid_pricing/.test(e ?? ""), e ?? "");
e = await expectError(c, "select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null::uuid, $3::jsonb, null)", [cust("01077770003"), lines, price({ coupon: "OFF", discount: 75 })]);
suite.check("a switched-off coupon is refused", /invalid_pricing/.test(e ?? ""), e ?? "");
e = await expectError(c, "select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null::uuid, $3::jsonb, null)", [cust("01077770004"), lines, price({ coupon: "TEN", discount: 40 })]);
suite.check("a discount bigger than the coupon gives is refused", /invalid_pricing/.test(e ?? ""), e ?? "");
e = await expectError(c, "select public.submit_store_order('shop-a', $1::jsonb, $2::jsonb, null::uuid, $3::jsonb, null)", [cust("01077770005"), lines, price({ coupon: "TEN", discount: 15 })]);
suite.check("the exact coupon discount is accepted", e === null, e ?? "");
await asOwner();
suite.finish();
process.exit(process.exitCode ?? 0);
