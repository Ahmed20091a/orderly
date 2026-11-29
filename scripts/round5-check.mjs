/** Round 5: public store, product-priced orders, seller review, customer accounts. Real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("round5");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const CUST = "cccccccc-0000-4000-8000-000000000001";
const CUST2 = "cccccccc-0000-4000-8000-000000000002";
await o.query(`insert into auth.users (id, email, raw_user_meta_data) values
  ('${CUST}','c1@x.test','{"account_type":"customer","name":"سارة","phone":"01011112222"}'),
  ('${CUST2}','c2@x.test','{"account_type":"customer","name":"علي","phone":"01033334444"}')`);
const count = async (t, w = "true") => Number((await o.query(`select count(*) n from public.${t} where ${w}`)).rows[0].n);
const asA = () => actAs(c, { role: "authenticated", sub: IDS.A });
const asB = () => actAs(c, { role: "authenticated", sub: IDS.B });
const asCust = (id = CUST) => actAs(c, { role: "authenticated", sub: id });
const asService = () => actAs(c, { role: "service_role" });
const asAnon = () => actAs(c, { role: "anon" });

// ---- customer signup
suite.check("customer signup creates a customers row and NO seller row", (await count("customers", `id='${CUST}'`)) === 1 && (await count("sellers", `id='${CUST}'`)) === 0);
suite.check("seller signup is unchanged (seller row, no customer row)", (await count("sellers", `id='${IDS.A}'`)) === 1 && (await count("customers", `id='${IDS.A}'`)) === 0);
await o.query(`insert into auth.users (id, email, raw_user_meta_data) values ('cccccccc-0000-4000-8000-000000000003','w@x.test','{"account_type":["customer"],"store_name":"x1"}')`);
suite.check("a non-string account_type falls back to the seller path", (await count("sellers", "id='cccccccc-0000-4000-8000-000000000003'")) === 1);

// ---- store settings
await asA();
let e = await expectError(c, "select public.set_store('Bad Slug', true)");
suite.check("invalid slug rejected", /invalid_store_slug/.test(e ?? ""), e ?? "");
for (const bad of ["admin", "a", "-abc", "abc-", "a--b", "x".repeat(41)]) {
  e = await expectError(c, "select public.set_store($1, true)", [bad]);
  suite.check(`slug ${JSON.stringify(bad.slice(0, 12))} rejected`, /invalid_store_slug/.test(e ?? ""), e ?? "");
}
e = await expectError(c, "select public.set_store('shop-a', true)");
suite.check("valid slug accepted", e === null, e ?? "");
await asB();
e = await expectError(c, "select public.set_store('shop-a', true)");
suite.check("slug already used by another seller is refused", /store_slug_taken/.test(e ?? ""), e ?? "");
e = await expectError(c, "update public.sellers set store_open = true, store_slug = 'hack' where id = $1", [IDS.B]);
suite.check("seller cannot write store columns directly (column grants)", /permission denied/.test(e ?? ""), e ?? "");
await asCust();
e = await expectError(c, "select public.set_store('cust-shop', true)");
suite.check("a customer cannot open a store", e !== null, e ?? "");

// ---- products
await asA();
const ins = (n, p) => expectError(c, "insert into public.products (seller_id, name, price) values ($1,$2,$3)", [IDS.A, n, p]);
suite.check("seller adds product", (await ins("قميص", 150)) === null && (await ins("حذاء", 300.5)) === null);
suite.check("negative price rejected", /check/.test((await ins("x", -1)) ?? ""));
suite.check("price above 1,000,000 rejected", /check/.test((await ins("x", 1000001)) ?? ""));
suite.check("empty name rejected", /check/.test((await ins("   ", 5)) ?? ""));
suite.check("seller cannot insert a product for another seller", /row-level security/.test((await expectError(c, "insert into public.products (seller_id, name, price) values ($1,'x',1)", [IDS.B])) ?? ""));
await asB();
await expectError(c, "insert into public.products (seller_id, name, price) values ($1,'منتج ب',10)", [IDS.B]);
suite.check("seller B does not see seller A products", Number((await c.query("select count(*) n from public.products")).rows[0].n) === 1);
await asAnon();
suite.check("anon cannot read products table", /permission denied/.test((await expectError(c, "select * from public.products")) ?? ""));
await actAs(c, { role: "owner" });
const P = (await o.query("select id, name from public.products where seller_id=$1 order by price", [IDS.A])).rows;
const prodShirt = P.find((r) => r.name === "قميص").id, prodShoes = P.find((r) => r.name === "حذاء").id;
const prodB = (await o.query("select id from public.products where seller_id=$1", [IDS.B])).rows[0].id;

// ---- public store read
await asService();
const store = (await c.query("select public.get_public_store('shop-a') s")).rows[0].s;
suite.check("public store returns name, currency and active products only", store.storeName === "متجر أ" && store.products.length === 2 && !JSON.stringify(store).includes("seller_id") && !JSON.stringify(store).includes("a@shop.test"));
suite.check("store keys are an allowlist", JSON.stringify(Object.keys(store).sort()) === JSON.stringify(["currency", "products", "slug", "storeName"]));
await actAs(c, { role: "owner" });
await o.query("update public.products set active=false where id=$1", [prodShoes]);
await asService();
suite.check("inactive products are hidden", (await c.query("select public.get_public_store('shop-a') s")).rows[0].s.products.length === 1);
await actAs(c, { role: "owner" });
await o.query("update public.products set active=true where id=$1", [prodShoes]);
await asService();
suite.check("unknown slug returns null", (await c.query("select public.get_public_store('nope-nope') s")).rows[0].s === null);
suite.check("malformed slug returns null (no SQL error)", (await c.query("select public.get_public_store(E'x''; drop') s")).rows[0].s === null);
await asAnon();
suite.check("anon cannot call get_public_store directly", /permission denied/.test((await expectError(c, "select public.get_public_store('shop-a')")) ?? ""));
suite.check("anon cannot call submit_store_order directly", /permission denied/.test((await expectError(c, "select public.submit_store_order('shop-a','{}'::jsonb,'[]'::jsonb,null)")) ?? ""));
await asCust();
suite.check("a signed-in customer cannot call submit_store_order directly", /permission denied/.test((await expectError(c, "select public.submit_store_order('shop-a','{}'::jsonb,'[]'::jsonb,null)")) ?? ""));
await actAs(c, { role: "owner" });
await o.query("update public.sellers set store_open=false where id=$1", [IDS.A]);
await asService();
suite.check("closed store returns null, same as unknown", (await c.query("select public.get_public_store('shop-a') s")).rows[0].s === null);
await actAs(c, { role: "owner" });
await o.query("update public.sellers set store_open=true where id=$1", [IDS.A]);

// ---- submit
const cust = (over = {}) => JSON.stringify({ name: "منى", phone: "01012345678", address: "القاهرة", notes: "", ...over });
const lines = (a) => JSON.stringify(a);
const submit = (slug, cu, ln, user = null) => c.query("select public.submit_store_order($1,$2::jsonb,$3::jsonb,$4) pid", [slug, cu, ln, user]);
await asService();
const r1 = await submit("shop-a", cust(), lines([{ product_id: prodShirt, quantity: 2 }, { product_id: prodShoes, quantity: 1 }]));
const o1 = (await o.query("select * from public.orders where public_id=$1", [r1.rows[0].pid])).rows[0];
suite.check("store order: pending, storefront, price from product list (2x150 + 300.50 = 600.50)", o1.review_status === "pending" && o1.source === "storefront" && Number(o1.total) === 600.5 && o1.seller_id === IDS.A);
suite.check("pending store order does not use the free plan quota", (await count("orders", `seller_id='${IDS.A}' and review_status='accepted'`)) === 0);
const items1 = (await o.query("select name, quantity, price from public.order_items where order_id=$1 order by position", [o1.id])).rows;
suite.check("item names and prices were copied from the products", items1.length === 2 && items1[0].name === "قميص" && Number(items1[0].price) === 150);
await actAs(c, { role: "owner" });
const tryS = async (slug, cu, ln, user = null) => { await asService(); try { await submit(slug, cu, ln, user); return null; } catch (x) { return x.message; } };
const bads = [
  ["client-supplied price is ignored (extra key)", "shop-a", cust({ phone: "01099990001" }), lines([{ product_id: prodShirt, quantity: 1, price: 0.01 }]), null, null],
  ["product of another seller", "shop-a", cust({ phone: "01099990002" }), lines([{ product_id: prodB, quantity: 1 }]), "invalid_items"],
  ["unknown product id", "shop-a", cust({ phone: "01099990003" }), lines([{ product_id: "11111111-1111-4111-8111-111111111111", quantity: 1 }]), "invalid_items"],
  ["quantity 0", "shop-a", cust({ phone: "01099990004" }), lines([{ product_id: prodShirt, quantity: 0 }]), "invalid_items"],
  ["quantity 21", "shop-a", cust({ phone: "01099990005" }), lines([{ product_id: prodShirt, quantity: 21 }]), "invalid_items"],
  ["fractional quantity", "shop-a", cust({ phone: "01099990006" }), lines([{ product_id: prodShirt, quantity: 1.5 }]), "invalid_items"],
  ["duplicate product line", "shop-a", cust({ phone: "01099990007" }), lines([{ product_id: prodShirt, quantity: 1 }, { product_id: prodShirt, quantity: 1 }]), "invalid_items"],
  ["empty lines", "shop-a", cust({ phone: "01099990008" }), lines([]), "invalid_items"],
  ["product id not a uuid", "shop-a", cust({ phone: "01099990009" }), lines([{ product_id: "1; drop table orders", quantity: 1 }]), "invalid_items"],
  ["short name", "shop-a", cust({ name: "ا" }), lines([{ product_id: prodShirt, quantity: 1 }]), "invalid_customer"],
  ["phone with letters", "shop-a", cust({ phone: "abc12345678" }), lines([{ product_id: prodShirt, quantity: 1 }]), "invalid_customer"],
  ["notes too long", "shop-a", cust({ notes: "x".repeat(501), phone: "01099990010" }), lines([{ product_id: prodShirt, quantity: 1 }]), "invalid_customer"],
  ["unknown store", "no-such-store", cust(), lines([{ product_id: prodShirt, quantity: 1 }]), "store_not_found"],
];
for (const [t, ...a] of bads) {
  const want = a.pop();
  const x = await tryS(...a);
  suite.check(`submit rejects: ${t}`, want === null ? x === null : new RegExp(want).test(x ?? ""), x ?? "ACCEPTED");
}
await actAs(c, { role: "owner" });
await o.query("delete from public.orders where source = 'storefront' and customer_phone = '01099990001'");

// ---- anti-spam: per phone pending cap, daily cap, store pending cap
await asService();
const PH = "01077776666";
for (let i = 0; i < 2; i++) await submit("shop-a", cust({ phone: PH }), lines([{ product_id: prodShirt, quantity: 1 }]));
suite.check("3rd pending order from the same phone is allowed", (await tryS("shop-a", cust({ phone: PH }), lines([{ product_id: prodShirt, quantity: 1 }]))) === null);
const x4 = await tryS("shop-a", cust({ phone: PH }), lines([{ product_id: prodShirt, quantity: 1 }]));
suite.check("4th pending order from the same phone is refused", /too_many_pending_for_phone/.test(x4 ?? ""), x4 ?? "ACCEPTED");
const x5 = await tryS("shop-a", cust({ phone: "+20 107-777-6666" }), lines([{ product_id: prodShirt, quantity: 1 }]));
suite.check("same phone written differently is still the same phone", /too_many_pending_for_phone/.test(x5 ?? ""), x5 ?? "ACCEPTED");
await actAs(c, { role: "owner" });
await o.query("update public.orders set created_at = now() where seller_id=$1 and source='storefront'", [IDS.A]);
await o.query(`insert into public.orders (seller_id, customer_name, customer_phone, source, review_status, status, created_at)
  select '${IDS.A}', 'سبام', '0100000' || lpad(g::text, 4, '0'), 'storefront', 'pending', 'new', now() from generate_series(1, 50) g`);
await asService();
const xb = await tryS("shop-a", cust({ phone: "01055550000" }), lines([{ product_id: prodShirt, quantity: 1 }]));
suite.check("store with 50 pending orders refuses more (store_busy)", /store_busy/.test(xb ?? ""), xb ?? "ACCEPTED");
await actAs(c, { role: "owner" });
await o.query("delete from public.orders where customer_name = 'سبام'");
await o.query("select set_config('orderly.review','on',false)");
await o.query("update public.orders set review_status='rejected', status='cancelled' where seller_id=$1 and source='storefront'", [IDS.A]);
await o.query("select set_config('orderly.review','off',false)");
await o.query(`insert into public.orders (seller_id, customer_name, customer_phone, source, review_status, status, created_at)
  select '${IDS.A}', 'يوم', '01088887777', 'storefront', 'rejected', 'cancelled', now() from generate_series(1, 10)`);
await asService();
const xd = await tryS("shop-a", cust({ phone: "01088887777" }), lines([{ product_id: prodShirt, quantity: 1 }]));
suite.check("daily cap per phone counts rejected orders too", /phone_daily_limit/.test(xd ?? ""), xd ?? "ACCEPTED");

// ---- suspended seller and maintenance mode
await actAs(c, { role: "owner" });
await o.query("update public.sellers set status='suspended' where id=$1", [IDS.A]);
await asService();
suite.check("suspended seller store looks closed", /store_not_found/.test((await tryS("shop-a", cust({ phone: "01066660000" }), lines([{ product_id: prodShirt, quantity: 1 }]))) ?? ""));
await actAs(c, { role: "owner" });
await o.query("update public.sellers set status='active' where id=$1", [IDS.A]);
await o.query(`update public.platform_settings set value = jsonb_set(value,'{maintenanceMode}','true') where key='platform'`);
await asService();
suite.check("maintenance mode stops new store orders", /maintenance_mode/.test((await tryS("shop-a", cust({ phone: "01066660001" }), lines([{ product_id: prodShirt, quantity: 1 }]))) ?? ""));
await actAs(c, { role: "owner" });
await o.query(`update public.platform_settings set value = jsonb_set(value,'{maintenanceMode}','false') where key='platform'`);
await o.query("delete from public.orders where source='storefront'");

// ---- seller review
await asService();
const pubA = (await submit("shop-a", cust({ phone: "01012000001" }), lines([{ product_id: prodShirt, quantity: 1 }]), CUST)).rows[0].pid;
const pubB = (await submit("shop-a", cust({ phone: "01012000002" }), lines([{ product_id: prodShirt, quantity: 1 }]))).rows[0].pid;
await actAs(c, { role: "owner" });
const idA = (await o.query("select id from public.orders where public_id=$1", [pubA])).rows[0].id;
const idB = (await o.query("select id from public.orders where public_id=$1", [pubB])).rows[0].id;
await asA();
suite.check("seller sees pending store orders", Number((await c.query("select count(*) n from public.orders where review_status='pending'")).rows[0].n) === 2);
e = await expectError(c, "update public.orders set status='confirmed' where id=$1", [idA]);
suite.check("seller cannot confirm a pending order by editing the status", /order_pending_review/.test(e ?? ""), e ?? "");
e = await expectError(c, "update public.orders set review_status='accepted' where id=$1", [idA]);
suite.check("seller cannot write review_status directly", /permission denied|order_field_locked/.test(e ?? ""), e ?? "");
e = await expectError(c, "update public.orders set customer_user_id=null where id=$1", [idA]);
suite.check("customer link cannot be edited", /permission denied|order_field_locked/.test(e ?? ""), e ?? "");
await asB();
e = await expectError(c, "select public.review_order($1,'accept')", [idA]);
suite.check("another seller cannot review the order", /order_not_found/.test(e ?? ""), e ?? "");
await asCust();
e = await expectError(c, "select public.review_order($1,'accept')", [idA]);
suite.check("a customer cannot review the order", /order_not_found/.test(e ?? ""), e ?? "");
await asA();
e = await expectError(c, "select public.review_order($1,'maybe')", [idA]);
suite.check("invalid decision rejected", /invalid_decision/.test(e ?? ""), e ?? "");
e = await expectError(c, "select public.review_order($1,'accept')", [idA]);
suite.check("seller accepts: confirmed + accepted", e === null && (await o.query("select review_status, status from public.orders where id=$1", [idA])).rows[0].review_status === "accepted");
suite.check("accepted order now uses quota", (await count("orders", `seller_id='${IDS.A}' and review_status='accepted'`)) === 1);
e = await expectError(c, "select public.review_order($1,'reject')", [idA]);
suite.check("an already reviewed order cannot be reviewed again", /order_not_found/.test(e ?? ""), e ?? "");
e = await expectError(c, "select public.review_order($1,'reject')", [idB]);
const rb = (await o.query("select review_status, status from public.orders where id=$1", [idB])).rows[0];
suite.check("seller rejects: cancelled + rejected", e === null && rb.review_status === "rejected" && rb.status === "cancelled");
e = await expectError(c, "update public.orders set status='confirmed' where id=$1", [idB]);
suite.check("a rejected order cannot be re-opened by editing the status", /order_pending_review/.test(e ?? ""), e ?? "");
e = await expectError(c, "update public.orders set payment_status='paid' where id=$1", [idA]);
suite.check("accepted order stays editable by the seller", e === null, e ?? "");

// ---- quota on accept
await actAs(c, { role: "owner" });
await o.query("update public.orders set status='cancelled' where id=$1", [idA]);
await o.query("update public.platform_settings set value = jsonb_set(value,'{freePlanMonthlyOrders}','1') where key='platform'");
await o.query(`insert into public.orders (seller_id, customer_name, customer_phone) values ('${IDS.A}','يدوي','01000000009')`);
await asService();
const pubC = (await submit("shop-a", cust({ phone: "01012000003" }), lines([{ product_id: prodShirt, quantity: 1 }]))).rows[0].pid;
await actAs(c, { role: "owner" });
const idC = (await o.query("select id from public.orders where public_id=$1", [pubC])).rows[0].id;
await asA();
e = await expectError(c, "select public.review_order($1,'accept')", [idC]);
suite.check("accepting beyond the free plan limit is refused", /free_plan_limit_reached/.test(e ?? ""), e ?? "");
suite.check("the order stays pending after the refused accept", (await o.query("select review_status from public.orders where id=$1", [idC])).rows[0].review_status === "pending");
await actAs(c, { role: "owner" });
await o.query("update public.platform_settings set value = jsonb_set(value,'{freePlanMonthlyOrders}','50') where key='platform'");

// ---- manual order path unchanged, direct insert cannot fake a store order
await asA();
e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone, source, review_status) values ($1,'x y','01000000000','storefront','pending')", [IDS.A]);
suite.check("seller cannot insert a store-source order directly (column grants)", /permission denied/.test(e ?? ""), e ?? "");
const mid = (await c.query("select public.create_order($1::jsonb,$2::jsonb) id", [JSON.stringify({ customer_name: "عميل", customer_phone: "01011111111", customer_address: "", channel: "whatsapp", notes: "", payment_method: "cash", payment_status: "unpaid", delivery_status: "pending" }), lines([{ name: "x", quantity: 1, price: 5 }])])).rows[0].id;
const mo = (await o.query("select source, review_status, customer_user_id from public.orders where id=$1", [mid])).rows[0];
suite.check("create_order still makes accepted manual orders", mo.source === "manual" && mo.review_status === "accepted" && mo.customer_user_id === null);

// ---- customer orders
await asCust();
const mine = (await c.query("select public.customer_orders() r")).rows[0].r;
suite.check("customer sees exactly their own order", mine.length === 1 && mine[0].publicId === pubA);
const keys = Object.keys(mine[0]).sort().join(",");
suite.check("customer order fields are an allowlist (no phone, address, notes, seller id)", keys === "createdAt,currency,deliveryStatus,items,paymentStatus,publicId,reviewStatus,status,storeName,total", keys);
suite.check("customer order has no personal data of the seller or buyer", !JSON.stringify(mine).includes("a@shop.test") && !JSON.stringify(mine).includes("01012000001") && !JSON.stringify(mine).includes("القاهرة"));
await asCust(CUST2);
suite.check("another customer sees nothing of it", (await c.query("select public.customer_orders() r")).rows[0].r.length === 0);
suite.check("customer cannot read orders table", /permission denied|^$/.test((await expectError(c, "select * from public.orders")) ?? "") || Number((await c.query("select count(*) n from public.orders")).rows[0].n) === 0);
await asA();
suite.check("a seller gets an empty customer_orders list", (await c.query("select public.customer_orders() r")).rows[0].r.length === 0);
await asAnon();
suite.check("anon cannot call customer_orders", /permission denied/.test((await expectError(c, "select public.customer_orders()")) ?? ""));
await asCust();
suite.check("customer can read own profile only", Number((await c.query("select count(*) n from public.customers")).rows[0].n) === 1);
e = await expectError(c, "update public.customers set email='evil@x.test' where id=$1", [CUST]);
suite.check("customer cannot edit their email column", /permission denied/.test(e ?? ""), e ?? "");
e = await expectError(c, "select count(*) from public.sellers");
suite.check("customer sees no seller rows", Number((await c.query("select count(*) n from public.sellers")).rows[0].n) === 0);

// ---- public tracking now has review status
await asService();
const pub = (await c.query("select public.get_public_order($1) r", [pubA])).rows[0].r;
suite.check("tracking returns reviewStatus and still no phone, address or notes", pub.reviewStatus === "accepted" && !JSON.stringify(pub).includes("0101200") && !("customer_address" in pub));

await c.end(); await o.end(); await stopServer();
suite.finish({ database: info.version });
