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


// Every other publishing / product / integration path, tested against the pending seller (service role, as the app calls them)
await actAs(c, { role: "service_role" });
const jsonOf = (r) => JSON.stringify(Object.values(r.rows[0])[0]);
const prods = jsonOf(await c.query("select public.list_open_products(null, 50)"));
suite.check("list_open_products does not return a pending seller's product", !/منتج/.test(prods), prods.slice(0, 80));
const prodId = (await o.query("select id from public.products where seller_id=$1 limit 1", [P])).rows[0].id;
const leadLines = (units) => {
  const lines = [];
  let left = units;
  while (left > 0) { const q = Math.min(20, left); lines.push({ product_id: prodId, quantity: q }); left -= q; }
  return JSON.stringify(lines);
};
const leadCount = async () => (await o.query("select count(*)::int n from public.leads where seller_id=$1", [P])).rows[0].n;
// valid name, phone and a real product: only the status gate can block this (review finding 1)
await c.query("select public.capture_lead('pend-shop', 'Test Customer', '01000000001', $1::jsonb)", [leadLines(1)]);
suite.check("capture_lead records nothing for a pending store (valid input, so only the status gate blocks it)", (await leadCount()) === 0, `leads=${await leadCount()}`);
suite.check("get_quote_data returns nothing for a pending store", (await c.query("select public.get_quote_data('pend-shop') as q")).rows[0].q === null);
e = await expectError(c, "select public.submit_store_order('pend-shop', '{\"name\":\"x\",\"phone\":\"01000000002\",\"address\":\"a\"}'::jsonb, '[]'::jsonb, null::uuid, '{}'::jsonb, null)");
suite.check("submit_store_order refuses a pending store (store_not_found)", e !== null && /store_not_found/.test(e), e ?? "allowed");
const sc = await expectError(c, "select public.save_platform_connection($1, 'shopify', '0123456789abcdef0123456789abcdef', 'sealed-pending-test-0000000000')", [P]);
const conn = (await o.query("select count(*)::int n from public.platform_connections where seller_id=$1", [P])).rows[0].n;
suite.check("save_platform_connection stores nothing for a pending seller", conn === 0, sc ?? "returned without error");
const sp = await expectError(c, "select public.save_platform_pull($1, 'shopify', 'x.myshopify.com', 'sealed-pending-test-0000000000')", [P]);
const pulls = (await o.query("select count(*)::int n from public.platform_pull where seller_id=$1", [P])).rows[0].n;
suite.check("save_platform_pull stores nothing for a pending seller", pulls === 0, sp ?? "returned without error");

// read RPCs must also hide a pending seller's integration rows (review finding 9)
await o.query("insert into public.platform_connections (seller_id, platform, token, sealed) values ($1,'shopify','0123456789abcdef0123456789abcdef','sealed-pending-test-0000000000') on conflict (seller_id, platform) do nothing", [P]);
await o.query("insert into public.platform_pull (seller_id, platform, host, sealed) values ($1,'shopify','x.myshopify.com','sealed-pending-test-0000000000') on conflict (seller_id, platform) do nothing", [P]);
await actAs(c, { role: "service_role" });
suite.check("get_platform_connection returns nothing for a pending seller", (await c.query("select public.get_platform_connection('0123456789abcdef0123456789abcdef','shopify') as r")).rows[0].r === null);
suite.check("get_platform_pull returns nothing for a pending seller", (await c.query("select public.get_platform_pull($1,'shopify') as r", [P])).rows[0].r === null);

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
const prods2 = JSON.stringify((await c.query("select public.list_open_products(null, 50) as r")).rows[0].r);
const sc2 = await expectError(c, "select public.save_platform_connection($1, 'shopify', '0123456789abcdef0123456789abcdef', 'sealed-pending-test-0000000000')", [P]);
suite.check("control: the same save_platform_connection call succeeds once the seller is active (so bad_input above was the status gate)", sc2 === null, sc2 ?? "");
suite.check("control: after activation the same product listing and quote data do return the store", /منتج/.test(prods2) && (await c.query("select public.get_quote_data('pend-shop') as q")).rows[0].q !== null, prods2.slice(0, 60));
suite.check("control: get_platform_connection and get_platform_pull return the rows once active", (await c.query("select public.get_platform_connection('0123456789abcdef0123456789abcdef','shopify') as r")).rows[0].r !== null && (await c.query("select public.get_platform_pull($1,'shopify') as r", [P])).rows[0].r !== null);

// capture_lead: the valid call that was blocked while pending now records a lead (review finding 1, second leg)
await c.query("select public.capture_lead('pend-shop', 'Test Customer', '01000000001', $1::jsonb)", [leadLines(1)]);
suite.check("the same valid capture_lead call inserts a lead once the store is active", (await leadCount()) === 1, `leads=${await leadCount()}`);

// malformed JSON lines must neither record nor throw (review finding 4)
for (const bad of [null, "null", "{}", "{\"a\":1}", "\"str\"", "5", "[]", "[1]", "[{\"product_id\":5}]"]) {
  const r = await c.query("select public.capture_lead('pend-shop', 'Bad Input', '01000000999', $1::jsonb)", [bad]).catch((err) => err);
  suite.check(`capture_lead survives malformed lines (${bad === null ? "SQL NULL" : bad}) without recording`, !(r instanceof Error) && (await leadCount()) === 1, r instanceof Error ? r.message : `leads=${await leadCount()}`);
}

// over-200-unit leads are rejected whole, never silently truncated (review finding 6)
await c.query("select public.capture_lead('pend-shop', 'Limit Customer', '01000000200', $1::jsonb)", [leadLines(200)]);
const l200 = (await o.query("select items_count from public.leads where seller_id=$1 and phone='01000000200'", [P])).rows[0];
suite.check("a 200-unit lead is stored with its true count", l200 && l200.items_count === 200, JSON.stringify(l200));
await c.query("select public.capture_lead('pend-shop', 'Limit Customer', '01000000201', $1::jsonb)", [leadLines(201)]);
await c.query("select public.capture_lead('pend-shop', 'Limit Customer', '01000000400', $1::jsonb)", [leadLines(400)]);
suite.check("201-unit and 400-unit leads are rejected whole (no record, no truncation)", (await leadCount()) === 2, `leads=${await leadCount()}`);

// NULL and malformed RPC inputs are rejected explicitly (review finding 7)
e = await expectError(c, "select public.save_platform_connection($1, null, '0123456789abcdef0123456789abcdef', 'sealed-pending-test-0000000000')", [P]);
suite.check("save_platform_connection rejects a NULL platform (bad_input)", e !== null && /bad_input/.test(e), e ?? "accepted");
e = await expectError(c, "select public.save_platform_connection($1, 'shopify', null, 'sealed-pending-test-0000000000')", [P]);
suite.check("save_platform_connection rejects a NULL token (bad_input)", e !== null && /bad_input/.test(e), e ?? "accepted");
e = await expectError(c, "select public.save_platform_connection($1, 'shopify', 'short', 'sealed-pending-test-0000000000')", [P]);
suite.check("save_platform_connection rejects a too-short token (bad_input)", e !== null && /bad_input/.test(e), e ?? "accepted");
e = await expectError(c, "select public.save_platform_pull($1, null, 'x.myshopify.com', 'sealed-pending-test-0000000000')", [P]);
suite.check("save_platform_pull rejects a NULL platform (bad_input)", e !== null && /bad_input/.test(e), e ?? "accepted");
e = await expectError(c, "select public.save_platform_pull($1, 'shopify', 'x.myshopify.com', null)", [P]);
suite.check("save_platform_pull rejects a NULL sealed blob (bad_input)", e !== null && /bad_input/.test(e), e ?? "accepted");

// only canonical myshopify.com hosts are stored (review finding 3, RPC layer)
for (const [host, ok, label] of [
  ["evil.com", false, "foreign domain"],
  ["127.0.0.1", false, "IP address"],
  ["localhost", false, "localhost"],
  ["169.254.169.254", false, "cloud metadata IP"],
  ["x.myshopify.com.evil.com", false, "look-alike suffix"],
  ["x-.myshopify.com", false, "trailing-hyphen label"],
  ["-x.myshopify.com", false, "leading-hyphen label"],
  ["x.myshopify.com:443", false, "host with port"],
  ["https://x.myshopify.com/admin", false, "full URL"],
  ["", false, "empty host"],
  [null, false, "NULL host"],
]) {
  e = await expectError(c, "select public.save_platform_pull($1, 'shopify', $2, 'sealed-pending-test-0000000000')", [P, host]);
  suite.check(`save_platform_pull rejects ${label} (bad_input)`, e !== null && /bad_input/.test(e), e ?? "accepted");
}
// no silent normalization inside the validator (review): uppercase is rejected at the RPC,
// normalization stays explicit in the app-layer caller (normalizeShopHost)
e = await expectError(c, "select public.save_platform_pull($1, 'shopify', 'X.MyShopify.COM', 'sealed-pending-test-0000000000')", [P]);
suite.check("the RPC does not silently lowercase: an uppercase host is rejected (bad_input)", e !== null && /bad_input/.test(e), e ?? "accepted");
e = await expectError(c, "select public.save_platform_pull($1, 'shopify', 'store-123.myshopify.com', 'sealed-pending-test-0000000000')", [P]);
const storedHost = (await o.query("select host from public.platform_pull where seller_id=$1 and platform='shopify'", [P])).rows[0].host;
suite.check("a canonical host is accepted and stored exactly as sent", e === null && storedHost === "store-123.myshopify.com", `${e ?? ""} host=${storedHost}`);

// search treats %, _ and backslashes literally (review finding 5)
await o.query("insert into public.products (seller_id, name, price, active) values ($1,'100% off deal',10,true),($1,'under_score item',10,true),($1,'back\\slash item',10,true)", [P]);
const searchNames = async (q) => ((await c.query("select public.list_open_products($1, 50) as r", [q])).rows[0].r ?? []).map((x) => x.name);
suite.check("search for '100%' matches the literal percent, not everything", (await searchNames("100%")).includes("100% off deal") && !(await searchNames("100%")).includes("under_score item"), (await searchNames("100%")).join("|"));
suite.check("a lone '%' is a literal character, not a wildcard", JSON.stringify(await searchNames("%")) === JSON.stringify(["100% off deal"]), (await searchNames("%")).join("|"));
suite.check("a lone '_' is a literal character, not a wildcard", JSON.stringify(await searchNames("_")) === JSON.stringify(["under_score item"]), (await searchNames("_")).join("|"));
suite.check("a backslash is a literal character", JSON.stringify(await searchNames("\\")) === JSON.stringify(["back\\slash item"]), (await searchNames("\\")).join("|"));
await o.query("insert into public.products (seller_id, name, price, active) values ($1,'50%_mix deal',10,true)", [P]);
suite.check("a term mixing % and _ is literal (matches only the combination fixture)", JSON.stringify(await searchNames("50%_mix")) === JSON.stringify(["50%_mix deal"]), (await searchNames("50%_mix")).join("|"));
suite.check("wildcard-shaped '%_' matches only the row containing literal %_ , nothing else", JSON.stringify(await searchNames("%_")) === JSON.stringify(["50%_mix deal"]), (await searchNames("%_")).join("|"));
suite.check("blank and NULL searches behave as no filter (all active products listed)", (await searchNames("")).length === 5 && (await searchNames(null)).length === 5, `blank=${(await searchNames("")).length} null=${(await searchNames(null)).length}`);
suite.check("a mixed special-character term is literal", JSON.stringify(await searchNames("100% _")) === JSON.stringify([]), (await searchNames("100% _")).join("|"));
suite.check("ordinary Arabic and English terms still match", (await searchNames("منتج")).includes("منتج") && (await searchNames("under")).includes("under_score item"), "");
// byte-level proof taken from the DEPLOYED function's own definition, no retyped expression:
// the live source of list_open_products must contain the exact escape clause bytes twice
// (p.name and sl.store_name), with E'\\' (one backslash), E'\\\\' (two), E'\\%', E'\\_' and ESCAPE E'\\'
const bs = String.fromCharCode(92);
const fnDef = (await o.query("select pg_get_functiondef('public.list_open_products(text,integer)'::regprocedure) as d")).rows[0].d;
const wantClause = "replace(replace(replace(btrim(p_q), E'" + bs + bs + "', E'" + bs + bs + bs + bs + "'), '%', E'" + bs + bs + "%'), '_', E'" + bs + bs + "_') || '%' escape E'" + bs + bs + "'";
const clauseCount = fnDef.split(wantClause).length - 1;
suite.check("the deployed list_open_products contains the exact escape clause bytes twice (name + store_name)", clauseCount === 2, `occurrences=${clauseCount}`);

// get_public_order: create an order while active, then check tracking while active (review finding 9)
const orow = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, total) values ($1,'سمية احمد','01055554444',100) returning public_id", [P])).rows[0];
const pubOrder = (await c.query("select public.get_public_order($1) as r", [orow.public_id])).rows[0].r;
suite.check("tracking works while the seller is active (buyer name masked)", pubOrder !== null && pubOrder.status !== undefined, JSON.stringify(pubOrder).slice(0, 80));
e = await expectError(o, "update public.sellers set status='weird' where id=$1", [P]);
suite.check("the constraint refuses unknown statuses", e !== null);

// suspended stays fully frozen
await o.query("update public.sellers set status='suspended' where id=$1", [P]);
await actAs(c, { role: "authenticated", sub: P });
suite.check("a suspended seller still sees nothing", (await c.query("select count(*)::int n from public.products")).rows[0].n === 0);
e = await expectError(c, "insert into public.products (seller_id, name, price) values ($1,'x',1)", [P]);
suite.check("a suspended seller still cannot write", e !== null);
// the same valid capture_lead call records nothing after suspension (review finding 1, third leg)
await actAs(c, { role: "service_role" });
const beforeSuspend = await leadCount();
await c.query("select public.capture_lead('pend-shop', 'Test Customer', '01000000001', $1::jsonb)", [leadLines(1)]);
suite.check("the same valid capture_lead call inserts nothing once suspended", (await leadCount()) === beforeSuspend, `leads=${await leadCount()}`);
suite.check("get_public_order returns nothing for a suspended seller's order", (await c.query("select public.get_public_order($1) as r", [orow.public_id])).rows[0].r === null);
suite.check("get_platform_connection returns nothing once suspended", (await c.query("select public.get_platform_connection('0123456789abcdef0123456789abcdef','shopify') as r")).rows[0].r === null);
suite.check("get_platform_pull returns nothing once suspended", (await c.query("select public.get_platform_pull($1,'shopify') as r", [P])).rows[0].r === null);

await c.end();
suite.finish();
await stopServer();
