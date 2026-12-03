/** Seller pending review (0135): build now, publish and take payments after the admin activates.
 *  Runs with the real signup behaviour (no test auto-activation). */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";

const suite = createSuite("seller-pending");
const info = await startServer();
const db = await freshDb(undefined, { realSignup: true });
const o = db.owner;
const P = "eeeeeeee-5555-4555-8555-eeeeeeeeeee1";
const G = "eeeeeeee-5555-4555-8555-eeeeeeeeeee2";
const ADMIN = "eeeeeeee-5555-4555-8555-eeeeeeeeeee3";
const SESSION = "eeeeeeee-5555-4555-8555-eeeeeeeeeee4";
const status = async (id) => (await o.query("select status from public.sellers where id=$1", [id])).rows[0]?.status;

await o.query(`insert into auth.users (id,email,raw_user_meta_data) values
  ($1,'pend@shop.test','{"store_name":"متجر جديد","owner_name":"س","phone":"01000000010","status":"active"}'),
  ($2,'admin@shop.test','{"store_name":"إدارة"}')`, [P, ADMIN]);
await o.query("insert into public.admins (user_id, note) values ($1,'t')", [ADMIN]);
suite.check("email signup creates a pending seller (metadata cannot pick the status)", (await status(P)) === "pending");

// Google path: complete_google_profile
await o.query("insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values ($1,'g@shop.test',now(),'{\"provider\":\"google\"}','{}')", [G]);
await o.query("insert into auth.identities (user_id, provider, identity_data) values ($1,'google','{\"email_verified\":true}')", [G]);
const gr = await o.query("select public.complete_google_profile($1,'seller','متجر جوجل','01000000011') as r", [G]).catch((e) => ({ rows: [{ r: e.message }] }));
suite.check("Google signup also creates a pending seller", (await status(G)) === "pending", String(gr.rows[0].r));

await o.query("update public.sellers set store_slug='pend-shop', store_open=true where id=$1", [P]);
const c = await connect(db.url);
await actAs(c, { role: "authenticated", sub: P });

// building is allowed
let e = await expectError(c, "insert into public.products (seller_id, name, price) values ($1,'منتج',10)", [P]);
suite.check("pending seller can add products", e === null, e ?? "");
e = await expectError(c, "insert into public.store_configs (seller_id, config) values ($1,'{\"a\":1}'::jsonb) on conflict (seller_id) do update set config = excluded.config", [P]);
suite.check("pending seller can save store settings", e === null, e ?? "");
e = await expectError(c, "insert into public.seller_gateways (seller_id, gateway, enabled, mode, fields, sealed) values ($1,'paymob',false,'test','{}'::jsonb,'placeholder-sealed-value-0000000000000001')", [P]);
suite.check("pending seller can save gateway keys (disabled)", e === null, e ?? "");
suite.check("pending seller can read their own products", (await c.query("select count(*)::int n from public.products")).rows[0].n === 1);

// publishing and money are blocked
e = await expectError(c, "insert into public.seller_gateways (seller_id, gateway, enabled, mode, fields) values ($1,'x',true,'test','{}'::jsonb)", [P]);
suite.check("pending seller cannot insert an enabled gateway", e !== null, e ?? "allowed");
e = await expectError(c, "select public.set_gateway_enabled('paymob', true)");
suite.check("pending seller cannot enable a gateway through the seller RPC", e !== null, e ?? "allowed");
e = await expectError(c, "select public.set_gateway_enabled('paymob', false)");
suite.check("pending seller gateway RPC refuses (forbidden), nothing to disable", e !== null);
e = await expectError(c, "insert into public.orders (seller_id, customer_name, customer_phone, total) values ($1,'x','01000000099',10)", [P]);
suite.check("pending seller cannot create orders, with a dedicated seller_pending error", e !== null && /seller_pending/.test(e), e ?? "allowed");
await actAs(c, { role: "service_role" });
const pub = (await c.query("select public.get_public_store('pend-shop') as s")).rows[0].s;
suite.check("a pending store is not public (get_public_store returns nothing)", pub === null, JSON.stringify(pub));
const list = (await c.query("select jsonb_array_length(public.list_open_stores(50))::int n")).rows[0].n;
suite.check("a pending store is not listed", list === 0);

// only an admin can activate
await actAs(c, { role: "authenticated", sub: P });
e = await expectError(c, "select public.admin_set_seller_status($1,'active')", [P]);
suite.check("a seller cannot activate themselves", e !== null && (await status(P)) === "pending", e ?? "");
e = await expectError(c, "update public.sellers set status='active' where id=$1", [P]);
suite.check("a seller cannot flip their own status by direct update", (await status(P)) === "pending", e ?? "");

await o.query("update public.admin_security set require_totp = false");
await o.query("insert into public.admin_email_codes (user_id, session_id, code_hash, expires_at, verified_at) values ($1,$2,$3, now() + interval '10 minutes', now())", [ADMIN, SESSION, "a".repeat(64)]);
await actAs(c, { role: "authenticated", sub: ADMIN, aal: "aal2", session: SESSION });
e = await expectError(c, "select public.admin_set_seller_status($1,'active')", [P]);
suite.check("an aal2 admin can activate a pending seller", e === null && (await status(P)) === "active", e ?? "");
const audit = (await o.query("select count(*)::int n from public.audit_log where action='seller.status_changed' and target_id=$1", [P])).rows[0].n;
suite.check("the activation is audit-logged", audit === 1);
e = await expectError(c, "select public.admin_set_seller_status($1,'bogus')", [P]);
suite.check("an invalid status is refused", e !== null && (await status(P)) === "active", e ?? "");
await actAs(c, { role: "service_role" });
const pub2 = (await c.query("select public.get_public_store('pend-shop') as s")).rows[0].s;
suite.check("after activation the store is public", pub2 !== null);
e = await expectError(o, "update public.sellers set status='weird' where id=$1", [P]);
suite.check("the constraint refuses unknown statuses", e !== null);

// suspended stays fully frozen
await o.query("update public.sellers set status='suspended' where id=$1", [P]);
await actAs(c, { role: "authenticated", sub: P });
suite.check("a suspended seller still sees nothing", (await c.query("select count(*)::int n from public.products")).rows[0].n === 0);
e = await expectError(c, "insert into public.products (seller_id, name, price) values ($1,'x',1)", [P]);
suite.check("a suspended seller still cannot write", e !== null);

await c.end();
suite.finish();
await stopServer();
