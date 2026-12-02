/** RLS and privilege tests on a real multi-connection PostgreSQL server. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("rls");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);

const orderIns = (id, name) =>
  o.query(
    `insert into public.orders (seller_id, customer_name, customer_phone, customer_address, notes, total)
     values ($1, $2, '01011111111', 'عنوان سري', 'ملاحظة داخلية', 100) returning id`,
    [id, name],
  );
const orderA = (await orderIns(IDS.A, "عميل أ")).rows[0].id;
const orderB = (await orderIns(IDS.B, "عميل ب")).rows[0].id;
await o.query(`insert into public.order_items (order_id, name, quantity, price) values ($1,'x',1,10)`, [orderB]);

suite.check("all four migrations apply on real PostgreSQL", true, info.version);

// seller isolation
await actAs(c, { role: "authenticated", sub: IDS.A });
let r = await c.query("select seller_id from public.orders");
suite.check("seller A reads only its own orders", r.rows.length === 1 && r.rows[0].seller_id === IDS.A);
r = await c.query("select id from public.order_items");
suite.check("seller A cannot read seller B's order items", r.rows.length === 0);
r = await c.query("update public.orders set status='delivered' where id=$1 returning id", [orderB]);
suite.check("seller A cannot update seller B's order", r.rows.length === 0);
r = await c.query("delete from public.orders where id=$1 returning id", [orderB]);
suite.check("seller A cannot delete seller B's order", r.rows.length === 0);
let e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'مزور','01000000009')", [IDS.B]);
suite.check("seller A cannot create an order for seller B", e !== null, e ?? "");
r = await c.query("select id from public.sellers");
suite.check("seller A sees only its own seller row", r.rows.length === 1 && r.rows[0].id === IDS.A);

// column privileges
e = await expectError(c, "update public.sellers set status='suspended' where id=$1", [IDS.A]);
suite.check("seller cannot change its own status", e !== null, e ?? "");
e = await expectError(c, "update public.orders set public_id='deadbeef' where id=$1", [orderA]);
suite.check("seller cannot rewrite public_id (column grant)", e !== null, e ?? "");
r = await c.query("update public.sellers set show_contact_on_tracking = true where id=$1 returning show_contact_on_tracking", [IDS.A]);
suite.check("seller can set its own contact opt-in", r.rows[0]?.show_contact_on_tracking === true);
await c.query("update public.sellers set show_contact_on_tracking = false where id=$1", [IDS.A]);

// admin-only tables
for (const table of ["admins", "audit_log", "rate_limits"]) {
  e = await expectError(c, `select * from public.${table}`);
  suite.check(`authenticated cannot read ${table}`, e !== null, e ?? "");
}
e = await expectError(c, "insert into public.admins (user_id) values ($1)", [IDS.A]);
suite.check("a seller cannot make itself admin", e !== null, e ?? "");
e = await expectError(c, "update public.platform_settings set value='{}'");
suite.check("authenticated cannot write platform_settings", e !== null, e ?? "");

// anon
await actAs(c, { role: "anon" });
for (const table of ["orders", "sellers", "order_items", "admins", "audit_log"]) {
  e = await expectError(c, `select * from public.${table}`);
  suite.check(`anon cannot read ${table}`, e !== null, e ?? "");
}
e = await expectError(c, "select key from public.platform_settings");
suite.check("anon can no longer read the platform_settings base table (0075)", e !== null, e ?? "ALLOWED");
r = await c.query("select key, value from public.platform_settings_public");
suite.check("anon reads the whitelist view instead (public by design)", r.rows.length >= 1 && Object.keys(r.rows[0].value).sort().join(",") === "freePlanMonthlyOrders,maintenanceMode,platformName,supportAgentName,supportWelcome,supportWhatsapp", JSON.stringify(r.rows));

// real service_role: privileges
await actAs(c, { role: "service_role" });
r = await c.query("select count(*)::int n from public.orders");
suite.check("service_role (real role switch) sees every order", r.rows[0].n === 2);
e = await expectError(c, "update public.audit_log set action='x'");
suite.check("service_role cannot update audit_log", e !== null, e ?? "");
e = await expectError(c, "delete from public.audit_log");
suite.check("service_role cannot delete audit_log", e !== null, e ?? "");

// tokens
await actAs(c, { role: "owner" });
r = await o.query("select public_id from public.orders");
suite.check("every public token is 48 lowercase hex chars (192 bit)", r.rows.every((x) => /^[a-f0-9]{48}$/.test(x.public_id)));
e = await expectError(o, "update public.orders set public_id='deadbeef' where id=$1", [orderA]);
suite.check("public_id is immutable even for the owner role", (e ?? "").includes("public_id_is_immutable"), e ?? "");
e = await expectError(o, "update public.orders set seller_id=$1 where id=$2", [IDS.B, orderA]);
suite.check("seller_id is immutable", (e ?? "").includes("seller_id_is_immutable"), e ?? "");
await o.query(`update public.platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '10000') where key='platform'`);
await o.query(`insert into public.orders (seller_id, customer_name, customer_phone)
               select '${IDS.A}', 'عميل ' || g, '01011111111' from generate_series(1, 300) g`);
const tokens = (await o.query("select public_id from public.orders where seller_id=$1", [IDS.A])).rows.map((x) => x.public_id);
const ids = new Set(tokens);
await o.query(`delete from public.orders where seller_id='${IDS.A}' and id <> '${orderA}'`);
await o.query(`update public.platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '50') where key='platform'`);
suite.check("301 tokens created by the real insert trigger are all distinct and 48 hex", ids.size === tokens.length && tokens.length === 301 && tokens.every((t) => /^[a-f0-9]{48}$/.test(t)));

// order total + suspended
await o.query(`insert into public.order_items (order_id, name, quantity, price) values ($1,'قميص',2,75.5),($1,'حزام',1,40)`, [orderA]);
r = await o.query("select total from public.orders where id=$1", [orderA]);
suite.check("order total follows its items", Number(r.rows[0].total) === 191);
await o.query("update public.sellers set status='suspended' where id=$1", [IDS.B]);
await actAs(c, { role: "authenticated", sub: IDS.B });
e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'عميل','01022222223')", [IDS.B]);
suite.check("suspended seller cannot create orders", (e ?? "").includes("seller_suspended"), e ?? "");
await o.query("update public.sellers set status='active' where id=$1", [IDS.B]);

// function privileges
await actAs(c, { role: "authenticated", sub: IDS.A });
for (const [fn] of [
  ["consume_rate_limit('x', repeat('a',64), 3, 60)", ""],
  ["get_public_order(repeat('a',48))", ""],
  ["claim_first_admin('" + IDS.A + "')", ""],
  ["is_admin()", ""],
  ["audit_log_purge(interval '120 days')", ""],
]) {
  e = await expectError(c, `select * from public.${fn}`);
  suite.check(`authenticated cannot execute ${fn.split("(")[0]}`, e !== null && /permission denied/.test(e), e ?? "no error");
}
await actAs(c, { role: "anon" });
e = await expectError(c, "select * from public.admin_stats()");
suite.check("anon cannot execute admin_stats", e !== null && /permission denied/.test(e), e ?? "");

await c.end();
await o.end();
await stopServer();
suite.finish({ database: info.version });
