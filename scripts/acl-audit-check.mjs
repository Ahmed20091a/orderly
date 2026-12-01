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

// ---- signed-in callable definer functions: a new one must be reviewed, and each must check who is calling
const REVIEWED = ["admin_access", "admin_audit_log", "admin_create_replacement", "admin_drop_push_subscription", "admin_email_verified", "admin_get_settings", "admin_issue_email_code", "admin_list_feedback", "admin_list_sellers", "admin_lookup_order", "admin_payment_exceptions", "admin_review_payment_exception", "admin_save_push_subscription", "admin_set_feedback_state", "admin_set_seller_status", "admin_stats", "admin_totp_required", "admin_update_settings", "admin_verify_email_code", "assert_admin_aal2", "customer_orders", "free_plan_limit", "help_admin_delete", "help_admin_end", "help_admin_mark_read", "help_admin_note", "help_admin_reply", "help_admin_set_status", "help_list_tickets", "list_platform_connections", "list_platform_pull", "remove_platform_connection", "request_platform", "review_order", "save_source_step", "seller_is_active", "seller_is_suspended", "set_store"];
const callable = (await o.query(`select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and has_function_privilege('authenticated', p.oid, 'execute') order by 1`)).rows;
const names = [...new Set(callable.map((f) => f.proname))];
suite.check("the signed-in callable SECURITY DEFINER functions are exactly the reviewed list", JSON.stringify(names) === JSON.stringify(REVIEWED), JSON.stringify(names.filter((x) => !REVIEWED.includes(x)).concat(REVIEWED.filter((x) => !names.includes(x)))));
const noCheck = callable.filter((f) => f.proname !== "free_plan_limit" && !/auth\.uid\(\)|assert_admin_aal2|is_admin\(\)/.test(f.prosrc)).map((f) => f.proname);
suite.check("every one of them reads the caller from auth.uid() or runs the admin check (free_plan_limit only reads a public number)", noCheck.length === 0, noCheck.join());
// ---- sequences, schema and default privileges
const seq = (await o.query(`select c.relname from pg_class c where c.relkind='S' and c.relnamespace='public'::regnamespace and (has_sequence_privilege('anon', c.oid, 'usage,update') or has_sequence_privilege('authenticated', c.oid, 'update'))`)).rows;
suite.check("anon and signed-in users can use or change no sequence they do not need", seq.length === 0, seq.map((r) => r.relname).join());
suite.check("anon cannot create objects in the public schema", !(await o.query("select has_schema_privilege('anon','public','create') x")).rows[0].x && !(await o.query("select has_schema_privilege('authenticated','public','create') x")).rows[0].x);
const colw = (await o.query(`select table_name, column_name from information_schema.column_privileges where table_schema='public' and grantee='anon' and privilege_type in ('INSERT','UPDATE')`)).rows;
suite.check("anon holds no column-level INSERT or UPDATE in public", colw.length === 0, JSON.stringify(colw.slice(0, 5)));
const trunc = (await o.query(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','PUBLIC') and privilege_type in ('TRUNCATE','TRIGGER','REFERENCES')`)).rows;
suite.check("no TRUNCATE, TRIGGER or REFERENCES for anon, signed-in users or PUBLIC on any public table", trunc.length === 0, JSON.stringify(trunc.slice(0, 5)));
const defs = (await o.query(`select r.rolname, d.defaclacl::text acl from pg_default_acl d join pg_roles r on r.oid=d.defaclrole join pg_namespace n on n.oid=d.defaclnamespace where n.nspname='public' and d.defaclobjtype='r'`)).rows;
const badDefault = defs.filter((d) => /(anon|authenticated)=[a-zA-Z*]*[Dxtm]/.test(d.acl));
suite.check("default privileges in public give anon and signed-in users no TRUNCATE, REFERENCES or TRIGGER on future tables", badDefault.length === 0, JSON.stringify(badDefault));
// a function created now, the way a migration creates it, must not be executable by anon or signed-in users
await o.query("begin");
await o.query("create function public.zz_new_fn() returns int language sql as $$ select 1 $$");
const nf = (await o.query("select has_function_privilege('anon','public.zz_new_fn()','EXECUTE') a, has_function_privilege('authenticated','public.zz_new_fn()','EXECUTE') u")).rows[0];
await o.query("rollback");
suite.check("a function created after the migrations is not executable by anon or signed-in users (no PUBLIC default)", nf.a === false && nf.u === false, JSON.stringify(nf));
suite.finish();
await stopServer();
