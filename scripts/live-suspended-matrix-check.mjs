// Freeze matrix on the LIVE database: all 9 merchant tables x read/insert/update/delete, one throwaway merchant, one transaction, rolled back.
// Needs DB_PASSWORD_FILE. The admin suspend/reactivate part acts as the existing admin through JWT claims only, inside the rolled-back transaction.
import pg from "pg";
import fs from "node:fs";
const raw = new pg.Client({ host: process.env.DB_HOST ?? "aws-0-eu-west-1.pooler.supabase.com", port: 5432, database: "postgres", user: process.env.DB_USER ?? "postgres.wtbsaufjnfgscoczeksm", password: fs.readFileSync(process.env.DB_PASSWORD_FILE, "utf8").trim(), ssl: { rejectUnauthorized: false } });
await raw.connect();
let failed = 0, total = 0;
const suite = { check(name, ok, got = "") { total++; if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}  [${String(got).slice(0, 160)}]`); } };
await raw.query("begin");
const A = (await raw.query(`insert into auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new)
 values (gen_random_uuid(),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','orderly-iso-matrix@example.test','x',now(),'{"provider":"email","providers":["email"]}','{"store_name":"Iso matrix","owner_name":"Iso"}',now(),now(),'','','','') returning id`)).rows[0].id;
const IDS = { A };
const o = { query: async (sql, p = []) => { await raw.query("reset role"); return raw.query(sql, p); } };
const c = raw;
const TABLES = ["orders", "order_items", "products", "seller_gateways", "leads", "store_configs", "seller_sources", "platform_requests", "order_payments"];
const asMerchant = async () => { await raw.query("reset role"); await raw.query("set local role authenticated"); await raw.query("select set_config('request.jwt.claims',$1,true), set_config('request.jwt.claim.sub',$2,true), set_config('request.jwt.claim.role','authenticated',true)", [JSON.stringify({ sub: IDS.A, role: "authenticated", aal: "aal1" }), IDS.A]); };
let n = 0;
const probe = async (sql, params = []) => {
  const sp = "m" + n++;
  await c.query("savepoint " + sp);
  let res;
  try { const r = await c.query(sql, params); res = { ok: true, rows: r.rowCount, data: r.rows }; }
  catch (e) { res = { ok: false, code: e.code, msg: e.message }; }
  await c.query("rollback to savepoint " + sp);
  return res;
};
const setStatus = (s) => o.query("update public.sellers set status=$2 where id=$1", [IDS.A, s]);

// give merchant A one real row in every table, so "0 rows" while suspended always means "cut off"
await o.query("insert into public.products(seller_id,name,price,active) values($1,'mx-p',50,true)", [A]);
const oid = (await o.query("insert into public.orders(seller_id,public_id,customer_name,customer_phone,customer_address,total,status,payment_status) values($1,repeat('5',48),'Mx Name','01000000000','Mx address 12',100,'new','unpaid') returning id", [A])).rows[0].id;
await o.query("insert into public.order_items(order_id,name,quantity,price) values($1,'mx-item',1,100)", [oid]);
await o.query("insert into public.seller_gateways(seller_id,gateway,sealed) values($1,'paymob','mxmxmxmxmxmxmxmxmxmxmxmx')", [A]);
await o.query("insert into public.leads(seller_id,name,phone,phone_key,items_count,total) values($1,'Mx Lead','01000000001','mxkey',1,10)", [A]);
await o.query("insert into public.store_configs(seller_id) values($1) on conflict do nothing", [A]);
await o.query("insert into public.seller_sources(seller_id) values($1) on conflict do nothing", [A]);
await o.query("insert into public.platform_requests(seller_id,name) values($1,'mx')", [A]);
await o.query("insert into public.order_payments(order_id,seller_id,gateway,provider_txn,amount_cents,outcome) values($1,$2,'paymob','mx-txn',10000,'paid')", [oid, A]);
await o.query("insert into public.platform_connections(seller_id,platform,token,sealed) values($1,'shopify',repeat('a',32),'mxmxmxmxmxmxmxmxmxmxmxmx')", [A]);
await o.query("insert into public.platform_events(seller_id,platform,external_id,order_id) values($1,'shopify','mx-1',$2)", [A, oid]);
await o.query("insert into public.platform_pull(seller_id,platform,host,sealed) values($1,'shopify','mx-shop.myshopify.com','mxmxmxmxmxmxmxmxmxmxmxmx')", [A]);
// which tables hold rows for merchant A (needed so "0 rows" means "cut off" and not "empty")
const mine = {};
for (const t of TABLES) {
  const col = t === "order_items" ? null : "seller_id";
  const r = col ? await o.query(`select count(*)::int n from public.${t} where ${t==='store_configs'||t==='seller_sources'?'seller_id':'seller_id'}=$1`, [IDS.A]) : await o.query(`select count(*)::int n from public.${t}`);
  mine[t] = r.rows[0].n;
}
console.log("rows held by A (owner view):", JSON.stringify(mine));

await setStatus("active");
await asMerchant();
const active = {};
for (const t of TABLES) active[t] = await probe(`select 1 from public.${t}`);
await setStatus("suspended");
await asMerchant();
for (const t of TABLES) {
  const r = await probe(`select 1 from public.${t}`);
  if (mine[t] > 0) suite.check(`read ${t}: active sees rows (control), suspended sees 0`, active[t].ok && active[t].rows > 0 && r.ok && r.rows === 0, `active=${active[t].rows} suspended=${r.rows}`);
  else suite.check(`read ${t}: suspended sees 0 rows (table has none for A, no positive control)`, r.ok && r.rows === 0, `rows=${r.rows}`);
  const u = await probe(`update public.${t} set ${t === "order_items" ? "name=name" : "seller_id=seller_id"}`);
  suite.check(`update ${t}: suspended changes 0 rows or is refused with 42501`, (u.ok && u.rows === 0) || (!u.ok && u.code === "42501"), JSON.stringify({ ok: u.ok, rows: u.rows, code: u.code }));
  const d = await probe(`delete from public.${t}`);
  suite.check(`delete ${t}: suspended deletes 0 rows or is refused with 42501`, (d.ok && d.rows === 0) || (!d.ok && d.code === "42501"), JSON.stringify({ ok: d.ok, rows: d.rows, code: d.code }));
}
// insert. Tables a signed-in merchant may insert into get a VALID insert: it must succeed while active (positive control)
// and be refused while suspended (full error text recorded). Tables with no insert grant for the signed-in role are
// reported as grant-level refusals, never as a freeze result.
const validInsert = {
  orders: { sql: "insert into public.orders(seller_id,customer_name,customer_phone,customer_address,total,payment_status) values ($1,'Mx New','01000000002','Mx address 12',10,'unpaid')", params: [IDS.A] },
  products: { sql: "insert into public.products(seller_id,name,price,active) values ($1,'mx-new',5,true)", params: [IDS.A] },
  seller_gateways: { sql: "insert into public.seller_gateways(seller_id,gateway,sealed,mode,fields,enabled) values ($1,'paymob','mxmxmxmxmxmxmxmxmxmxmxmx','test','{}'::jsonb,false)", params: [IDS.A], before: "delete from public.seller_gateways where seller_id = $1" },
  store_configs: { sql: "insert into public.store_configs(seller_id,config) values ($1,'{}'::jsonb)", params: [IDS.A], before: "delete from public.store_configs where seller_id = $1" },
  order_items: { sql: "insert into public.order_items(order_id,name,quantity,price) values ($1,'mx-new',1,5)", params: [oid] },
};
for (const t of TABLES) {
  const g = (await o.query("select has_table_privilege('authenticated', 'public.' || $1, 'INSERT') t, exists (select 1 from information_schema.column_privileges where table_schema='public' and table_name=$1 and grantee='authenticated' and privilege_type='INSERT') c", [t])).rows[0];
  const insertable = g.t || g.c;
  const v = validInsert[t];
  if (!insertable) {
    suite.check(`insert ${t}: no insert grant for signed-in users (refused by grant, not by the freeze)`, !v, "grant-level");
    await setStatus("suspended"); await asMerchant();
    const s2 = await probe(`insert into public.${t} default values`);
    suite.check(`insert ${t}: refused with 42501 while suspended too`, !s2.ok && s2.code === "42501", `${s2.code}: ${(s2.msg ?? "").slice(0, 70)}`);
    continue;
  }
  suite.check(`insert ${t}: a valid insert is defined for the positive control`, !!v);
  if (v.before) await o.query(v.before, [IDS.A]);
  await setStatus("active"); await asMerchant();
  const a = await probe(v.sql, v.params);
  suite.check(`insert ${t}: ACTIVE merchant's valid insert succeeds (control)`, a.ok && a.rows === 1, a.ok ? "ok" : `${a.code}: ${a.msg.slice(0, 80)}`);
  await setStatus("suspended"); await asMerchant();
  const s1 = await probe(v.sql, v.params);
  // orders has a BEFORE INSERT trigger that refuses a suspended seller first (P0001 seller_suspended); the others are refused by the restrictive policy
  const refused = !s1.ok && ((s1.code === "42501" && /row-level security/.test(s1.msg)) || (t === "orders" && s1.code === "P0001" && /seller_suspended/.test(s1.msg)));
  suite.check(`insert ${t}: SUSPENDED merchant's same insert is refused (row-level security, or the seller_suspended trigger for orders)`, refused, s1.ok ? "accepted" : `${s1.code}: ${s1.msg.slice(0, 80)}`);
}

// the two platform tables are not touched directly by signed-in users at all
{
  const g = await o.query("select table_name, privilege_type from information_schema.role_table_grants where table_schema='public' and table_name in ('platform_connections','platform_events','platform_pull') and grantee in ('authenticated','anon','PUBLIC')");
  suite.check("platform_connections, platform_events and platform_pull have no direct grants for signed-in or anonymous roles", g.rowCount === 0, JSON.stringify(g.rows));
}
// the 7 merchant functions while suspended: exact error text; active control does not raise it
const calls = [
  ["set_store", "select public.set_store('shop-zzz', true)"],
  ["save_source_step", "select public.save_source_step('shopify', 1, false, false)"],
  ["list_platform_connections", "select * from public.list_platform_connections()"],
  ["list_platform_pull", "select * from public.list_platform_pull()"],
];
for (const [name, sql] of calls) {
  await setStatus("active"); await asMerchant();
  const a = await probe(sql);
  await setStatus("suspended"); await asMerchant();
  const s = await probe(sql);
  const refused = (!s.ok && /seller_suspended/.test(s.msg)) || (s.ok && s.rows === 0 && a.ok && a.rows > 0);
  suite.check(`function ${name}: active control works, suspended is refused or sees nothing`, a.ok && refused, `active=${a.ok ? "ok/" + a.rows : a.msg} suspended=${s.ok ? "ok/" + s.rows : s.msg.slice(0, 40)}`);
}


// Admin suspend and reactivate through the real admin function, live. The throwaway merchant above is the only row touched.
// The admin identity is only a JWT claim inside this rolled-back transaction (aal2): no sign-in, no change to the admin account.
{
  await raw.query("reset role");
  const adm = (await raw.query("select user_id from public.admins order by created_at limit 1")).rows[0];
  suite.check("live: an admin row exists to act as (read only)", !!adm, adm ? "found" : "none");
  if (adm) {
    const asAdmin = async () => { await raw.query("reset role"); await raw.query("set local role authenticated"); await raw.query("select set_config('request.jwt.claims',$1,true), set_config('request.jwt.claim.sub',$2,true), set_config('request.jwt.claim.role','authenticated',true)", [JSON.stringify({ sub: adm.user_id, role: "authenticated", aal: "aal2" }), adm.user_id]); };
    const status = async () => (await o.query("select status from public.sellers where id=$1", [A])).rows[0].status;
    const call = async (st) => { await raw.query("savepoint adm"); try { await asAdmin(); await raw.query("select public.admin_set_seller_status($1, $2)", [A, st]); await raw.query("release savepoint adm"); return { ok: true }; } catch (e) { await raw.query("rollback to savepoint adm"); return { ok: false, msg: e.message }; } };
    await o.query("update public.sellers set status='active' where id=$1", [A]);
    let r = await call("suspended");
    suite.check("live: admin (aal2) suspends the throwaway merchant", r.ok && (await status()) === "suspended", r.msg ?? "ok");
    await asMerchant();
    const frozen = await probe("select 1 from public.products");
    suite.check("live: while suspended the merchant reads 0 products (it owns rows)", frozen.ok && frozen.rows === 0 && mine.products > 0, `rows=${frozen.rows}`);
    r = await call("active");
    suite.check("live: admin (aal2) reactivates the throwaway merchant", r.ok && (await status()) === "active", r.msg ?? "ok");
    await asMerchant();
    const back = await probe("select 1 from public.products");
    suite.check("live: after reactivation the merchant reads its products again", back.ok && back.rows === mine.products, `rows=${back.rows}`);
    const upd = await probe("update public.products set price = price");
    suite.check("live: after reactivation the merchant updates its products again", upd.ok && upd.rows === mine.products, `rows=${upd.rows}`);
    const au = (await o.query("select count(*)::int n from public.audit_log where action='seller.status_changed' and target_id=$1", [String(A)])).rows[0].n;
    suite.check("live: both status changes wrote audit rows (rolled back with the rest)", au === 2, `rows=${au}`);
  }
}

await raw.query("reset role");
await raw.query("rollback");
console.log(failed ? `\n${failed} FAILED of ${total}` : `\n[live-suspended-matrix] ${total}/${total} checks passed (rolled back, nothing kept)`);
console.log("left behind:", (await raw.query("select count(*)::int n from auth.users where email like 'orderly-iso-%'")).rows[0].n);
await raw.end();
process.exit(failed ? 1 : 0);
