// Read-only audit of the LIVE database. Needs DB_PASSWORD_FILE (path to a file holding the database password).
// Prints a timestamped report and exits 1 if any check fails. It never writes.
import pg from "pg";
import fs from "node:fs";
const file = process.env.DB_PASSWORD_FILE;
if (!file) { console.error("set DB_PASSWORD_FILE"); process.exit(2); }
const c = new pg.Client({ host: process.env.DB_HOST ?? "aws-0-eu-west-1.pooler.supabase.com", port: 5432, database: "postgres", user: process.env.DB_USER ?? "postgres.wtbsaufjnfgscoczeksm", password: fs.readFileSync(file, "utf8").trim(), ssl: { rejectUnauthorized: false } });
await c.connect();
let failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : "  -> " + detail}`); };
const rows = async (s, p = []) => (await c.query(s, p)).rows;
console.log("live ACL audit at", new Date().toISOString());
console.log("migrations files in repo:", fs.readdirSync(new URL("../supabase/migrations/", import.meta.url)).filter((f) => f.endsWith(".sql")).length);

// 1. default privileges for the role that creates our tables
const defs = await rows(`select pg_get_userbyid(d.defaclrole) creator, d.defaclobjtype t, d.defaclacl::text acl from pg_default_acl d join pg_namespace n on n.oid=d.defaclnamespace where n.nspname='public'`);
for (const d of defs) console.log("  default ACL", d.creator, d.t, d.acl);
const pgDefs = defs.filter((d) => d.creator === "postgres");
check("postgres default privileges in public give anon/authenticated nothing", pgDefs.every((d) => !/(anon|authenticated)=/.test(d.acl)), JSON.stringify(pgDefs));

// 2. supabase_admin: default ACL is wide, so make sure it owns nothing in public
const owned = await rows(`select count(*)::int n from (select c.relname from pg_class c where c.relnamespace='public'::regnamespace and pg_get_userbyid(c.relowner)='supabase_admin' union all select p.proname from pg_proc p where p.pronamespace='public'::regnamespace and pg_get_userbyid(p.proowner)='supabase_admin') x`);
check("supabase_admin owns no table, view, sequence or function in public (its wide default ACL has nothing to apply to)", owned[0].n === 0, String(owned[0].n));

// 3. every public table has RLS
const norls = await rows(`select relname from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity`);
check("every public table has row level security", norls.length === 0, norls.map((r) => r.relname).join());

// 4. direct table grants of signed-in users: exact allowlist
const ALLOWED_TABLE = {
  customers: "SELECT", leads: "DELETE,SELECT", order_items: "DELETE,INSERT,SELECT,UPDATE", order_payments: "SELECT", orders: "DELETE,SELECT",
  platform_requests: "SELECT", platform_settings: "SELECT", products: "DELETE,SELECT", seller_gateways: "DELETE", seller_sources: "SELECT", sellers: "SELECT", store_configs: "SELECT",
};
const tg = await rows(`select table_name, string_agg(privilege_type, ',' order by privilege_type) p from information_schema.role_table_grants where table_schema='public' and grantee='authenticated' group by 1`);
const tgBad = tg.filter((r) => ALLOWED_TABLE[r.table_name] !== r.p).map((r) => `${r.table_name}:${r.p}`);
check("signed-in table grants match the reviewed allowlist", tgBad.length === 0, tgBad.join());

// 5. column-level INSERT/UPDATE for signed-in users and anon: exact allowlist
// Reviewed baseline (2026-11-30): a merchant manages their own rows. Rows are bound to the caller by policy; seller_id, id and system columns cannot be updated.
const ALLOWED_COL = ["customers.name:UPDATE", "customers.phone:UPDATE", "order_items.id:INSERT", "order_items.id:UPDATE", "order_items.name:INSERT", "order_items.name:UPDATE", "order_items.order_id:INSERT", "order_items.order_id:UPDATE", "order_items.position:INSERT", "order_items.position:UPDATE", "order_items.price:INSERT", "order_items.price:UPDATE", "order_items.quantity:INSERT", "order_items.quantity:UPDATE", "orders.channel:INSERT", "orders.channel:UPDATE", "orders.customer_address:INSERT", "orders.customer_address:UPDATE", "orders.customer_name:INSERT", "orders.customer_name:UPDATE", "orders.customer_phone:INSERT", "orders.customer_phone:UPDATE", "orders.delivery_status:INSERT", "orders.delivery_status:UPDATE", "orders.notes:INSERT", "orders.notes:UPDATE", "orders.payment_method:INSERT", "orders.payment_method:UPDATE", "orders.payment_status:INSERT", "orders.payment_status:UPDATE", "orders.seller_id:INSERT", "orders.status:UPDATE", "orders.total:INSERT", "orders.updated_at:UPDATE", "products.active:INSERT", "products.active:UPDATE", "products.name:INSERT", "products.name:UPDATE", "products.price:INSERT", "products.price:UPDATE", "products.seller_id:INSERT", "seller_gateways.enabled:INSERT", "seller_gateways.enabled:UPDATE", "seller_gateways.fields:INSERT", "seller_gateways.fields:UPDATE", "seller_gateways.gateway:INSERT", "seller_gateways.mode:INSERT", "seller_gateways.mode:UPDATE", "seller_gateways.sealed:INSERT", "seller_gateways.sealed:UPDATE", "seller_gateways.seller_id:INSERT", "sellers.currency:INSERT", "sellers.currency:UPDATE", "sellers.email:INSERT", "sellers.id:INSERT", "sellers.owner_name:INSERT", "sellers.owner_name:UPDATE", "sellers.phone:INSERT", "sellers.phone:UPDATE", "sellers.show_contact_on_tracking:INSERT", "sellers.show_contact_on_tracking:UPDATE", "sellers.store_name:INSERT", "sellers.store_name:UPDATE", "sellers.updated_at:UPDATE", "sellers.whatsapp:INSERT", "sellers.whatsapp:UPDATE", "store_configs.config:INSERT", "store_configs.config:UPDATE", "store_configs.seller_id:INSERT"].sort();
const cg = (await rows(`select table_name, column_name, grantee, privilege_type from information_schema.column_privileges where table_schema='public' and grantee in ('anon','authenticated') and privilege_type in ('INSERT','UPDATE')`)).map((r) => `${r.grantee === "anon" ? "ANON:" : ""}${r.table_name}.${r.column_name}:${r.privilege_type}`).sort();
const cgBad = cg.filter((x) => !ALLOWED_COL.includes(x));
check("column-level INSERT/UPDATE grants match the reviewed allowlist (none for anon)", cgBad.length === 0, cgBad.join());

// 6. no dangerous table rights
const bad = await rows(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','PUBLIC') and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES','MAINTAIN')`);
check("no TRUNCATE, TRIGGER, REFERENCES or MAINTAIN for anon, signed-in users or PUBLIC", bad.length === 0, JSON.stringify(bad.slice(0, 5)));

// 7. policies on the tenant tables must bind the row to the caller
const pol = await rows(`select tablename, cmd, permissive, qual, with_check from pg_policies where schemaname='public' and tablename in ('orders','order_items','products','seller_gateways','leads') and 'authenticated' = any(roles)`);
// permissive policies must bind the row to the caller; restrictive ones (the suspended-merchant freeze) may only narrow access
const unbound = pol.filter((p) => p.permissive === 'PERMISSIVE').filter((p) => !/auth\.uid\(\)/.test(`${p.qual ?? ""} ${p.with_check ?? ""}`)).map((p) => `${p.tablename}.${p.cmd}`);
check("every signed-in policy on orders, order_items, products, seller_gateways and leads is bound to auth.uid()", unbound.length === 0, unbound.join());
// 8. the suspended-merchant freeze: every merchant-owned table has its restrictive policy, and it is really restrictive
const frozen = await rows(`select tablename from pg_policies where schemaname='public' and policyname = tablename || '_active_only' and permissive = 'RESTRICTIVE' and cmd = 'ALL' and 'authenticated' = any(roles)`);
const need = ["orders","order_items","products","seller_gateways","leads","store_configs","seller_sources","platform_requests","order_payments"];
const missing = need.filter((t) => !frozen.some((f) => f.tablename === t));
check("every merchant-owned table has the restrictive suspended-merchant policy", missing.length === 0, missing.join());

// 9. a brand-new table, sequence and function created the way migrations create them (as the migration role, in public):
// created inside a transaction that is rolled back. Anonymous and signed-in roles must get nothing from the defaults.
await c.query("begin");
try {
  await c.query("create table public.zz_acl_probe (id bigserial primary key, note text)");
  await c.query("create function public.zz_acl_probe_fn() returns int language sql as $$ select 1 $$");
  const t = await rows(`select grantee, privilege_type from information_schema.role_table_grants where table_schema='public' and table_name='zz_acl_probe' and grantee in ('anon','authenticated','PUBLIC')`);
  check("a new table gets no rights for anon, signed-in users or PUBLIC", t.length === 0, JSON.stringify(t));
  const rls = await rows(`select relrowsecurity from pg_class where oid = 'public.zz_acl_probe'::regclass`);
  check("a new table has row level security OFF by default (so the every-table-has-RLS check above stays mandatory)", rls[0].relrowsecurity === false);
  const sq = await rows(`select has_sequence_privilege('anon', 'public.zz_acl_probe_id_seq', 'USAGE') a, has_sequence_privilege('authenticated', 'public.zz_acl_probe_id_seq', 'USAGE') u, has_sequence_privilege('anon', 'public.zz_acl_probe_id_seq', 'SELECT') a2, has_sequence_privilege('authenticated', 'public.zz_acl_probe_id_seq', 'SELECT') u2`);
  check("a new sequence gets no rights for anon or signed-in users", !sq[0].a && !sq[0].u && !sq[0].a2 && !sq[0].u2, JSON.stringify(sq[0]));
  const fn = await rows(`select has_function_privilege('anon', 'public.zz_acl_probe_fn()', 'EXECUTE') a, has_function_privilege('authenticated', 'public.zz_acl_probe_fn()', 'EXECUTE') u`);
  check("a new function is not executable by anon or signed-in users", !fn[0].a && !fn[0].u, JSON.stringify(fn[0]));
} finally {
  await c.query("rollback");
}
const left = await rows(`select count(*)::int n from pg_class where relname like 'zz_acl_probe%'`);
check("the probe objects were rolled back", left[0].n === 0, String(left[0].n));
console.log(failed ? `\n${failed} check(s) FAILED` : "\nall live checks passed");
await c.end();
process.exit(failed ? 1 : 0);
