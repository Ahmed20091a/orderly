/** Permission audit on real PostgreSQL after every migration: definer functions, EXECUTE grants, table RLS and grants. */
import { startServer, stopServer, freshDb, createSuite } from "./lib/pg-harness.mjs";
const suite = createSuite("acl-audit");
await startServer();
const db = await freshDb(); const o = db.owner;
const fn = (await o.query(`select p.proname, p.prosecdef sd, coalesce(array_to_string(p.proconfig,','),'') cfg, p.prorettype = 'pg_catalog.trigger'::regtype trg,
  has_function_privilege('anon', p.oid,'execute') anon_x
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'`)).rows;
suite.check("every SECURITY DEFINER function pins its search_path", fn.filter((f) => f.sd && !/search_path/.test(f.cfg)).length === 0, fn.filter((f) => f.sd && !/search_path/.test(f.cfg)).map((f) => f.proname).join());
suite.check("no trigger function is executable by anon", fn.filter((f) => f.trg && f.anon_x).length === 0, fn.filter((f) => f.trg && f.anon_x).map((f) => f.proname).join());
const anonDefiner = fn.filter((f) => f.sd && !f.trg && f.anon_x).map((f) => f.proname);
suite.check("anon can run no SECURITY DEFINER function", anonDefiner.length === 0, anonDefiner.join());
const tb = (await o.query(`select c.relname, c.relrowsecurity rls, has_table_privilege('anon',c.oid,'insert,update,delete') anon_w from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'`)).rows;
suite.check("every public table has row level security", tb.filter((t) => !t.rls).length === 0, tb.filter((t) => !t.rls).map((t) => t.relname).join());
suite.check("anon can write to no public table", tb.filter((t) => t.anon_w).length === 0, tb.filter((t) => t.anon_w).map((t) => t.relname).join());
const secret = ["password_reset_codes", "signup_codes", "admin_email_codes", "admin_email_code_log", "rate_limits", "admins", "audit_log", "coupon_uses"];
const leak = (await o.query(`select c.relname from pg_class c where c.relnamespace='public'::regnamespace and c.relname = any($1) and (has_table_privilege('authenticated',c.oid,'select,insert,update,delete') or has_table_privilege('anon',c.oid,'select,insert,update,delete'))`, [secret])).rows;
suite.check("code, rate-limit, admin and audit tables are closed to anon and signed-in users", leak.length === 0, leak.map((t) => t.relname).join());
suite.finish();
await stopServer();
