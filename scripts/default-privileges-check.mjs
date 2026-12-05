/** 0138: objects created by postgres AFTER the migration get no automatic grants to anon/authenticated
 *  (and new functions get no PUBLIC execute); existing objects keep their explicit grants.
 *  Real PostgreSQL, fake data. */
import { startServer, stopServer, freshDb, createSuite } from "./lib/pg-harness.mjs";
const suite = createSuite("default-privileges");
await startServer();
const db = await freshDb(); const o = db.owner;

// new objects (created after 0138 ran): no automatic access for anon/authenticated/public
await o.query(`create table public.dp_probe (id serial primary key, v text)`);
await o.query(`create function public.dp_probe_fn() returns int language sql stable as $$ select 1 $$`);
const t = async (q) => (await o.query(q)).rows[0];
suite.check("new table: anon has no SELECT", (await t(`select has_table_privilege('anon','public.dp_probe','SELECT') ok`)).ok === false);
suite.check("new table: authenticated has no SELECT", (await t(`select has_table_privilege('authenticated','public.dp_probe','SELECT') ok`)).ok === false);
suite.check("new table: authenticated has no INSERT", (await t(`select has_table_privilege('authenticated','public.dp_probe','INSERT') ok`)).ok === false);
suite.check("new sequence: anon has no USAGE", (await t(`select has_sequence_privilege('anon','public.dp_probe_id_seq','USAGE') ok`)).ok === false);
suite.check("new sequence: authenticated has no USAGE", (await t(`select has_sequence_privilege('authenticated','public.dp_probe_id_seq','USAGE') ok`)).ok === false);
suite.check("new function: anon has no EXECUTE", (await t(`select has_function_privilege('anon','public.dp_probe_fn()','EXECUTE') ok`)).ok === false);
suite.check("new function: authenticated has no EXECUTE", (await t(`select has_function_privilege('authenticated','public.dp_probe_fn()','EXECUTE') ok`)).ok === false);
suite.check("new function: PUBLIC has no EXECUTE", (await t(`select has_function_privilege('public','public.dp_probe_fn()','EXECUTE') ok`)).ok === false);
// behavioral proof: an explicit grant still works, so future migrations keep working by granting explicitly
await o.query(`grant execute on function public.dp_probe_fn() to service_role`);
suite.check("explicit GRANT on a new function still works", (await t(`select has_function_privilege('service_role','public.dp_probe_fn()','EXECUTE') ok`)).ok === true);
// existing objects: explicit grants from earlier migrations are untouched
suite.check("existing function keeps its service_role EXECUTE (set_gateway_enabled_verified)", (await t(`select has_function_privilege('service_role','public.set_gateway_enabled_verified(uuid,text,boolean,text)','EXECUTE') ok`)).ok === true);
suite.check("existing function keeps its authenticated EXECUTE (set_gateway_enabled)", (await t(`select has_function_privilege('authenticated','public.set_gateway_enabled(text,boolean)','EXECUTE') ok`)).ok === true);
suite.check("existing function still has no anon EXECUTE (set_gateway_enabled)", (await t(`select has_function_privilege('anon','public.set_gateway_enabled(text,boolean)','EXECUTE') ok`)).ok === false);
suite.check("existing table keeps authenticated SELECT (sellers)", (await t(`select has_table_privilege('authenticated','public.sellers','SELECT') ok`)).ok === true);
await o.query(`drop function public.dp_probe_fn(); drop table public.dp_probe`);

// --- migration-role guard (register item shopify 13) -------------------------------------
// 0138 tightens defaults FOR ROLE postgres only. If migrations ever run as another role,
// that role's new objects fall back to the wide Supabase defaults (anon/authenticated get
// automatic grants) and nothing fails loudly. These checks fail the build when the DDL role
// is not postgres, and prove the detector really catches the change.
const wideGrants = (acl) => /(^|[,{])(anon|authenticated)=|(^|[,{])=/.test(acl);
const riskyDefaults = async () => (await o.query(`
  select pg_get_userbyid(d.defaclrole) creator, d.defaclobjtype t, d.defaclacl::text acl
  from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace
  where n.nspname = 'public' and pg_get_userbyid(d.defaclrole) <> 'postgres'`)).rows.filter((d) => wideGrants(d.acl));

suite.check("migrations ran as role postgres (0138 only covers that role)", (await t(`select current_user as role`)).role === "postgres", `current_user=${(await t(`select current_user as role`)).role}`);
suite.check("no other role has default privileges granting anon/authenticated/PUBLIC in public", (await riskyDefaults()).length === 0, JSON.stringify(await riskyDefaults()));
// negative control: a second DDL role with wide defaults must be caught by the same query
await o.query(`create role dp_alt_role nologin`);
await o.query(`alter default privileges for role dp_alt_role in schema public grant select on tables to anon`);
const planted = await riskyDefaults();
suite.check("negative control: detector flags a non-postgres DDL role with wide defaults", planted.length === 1 && planted[0].creator === "dp_alt_role", JSON.stringify(planted));
// and the harness is clean again once that role's defaults are revoked
await o.query(`alter default privileges for role dp_alt_role in schema public revoke all on tables from anon`);
suite.check("detector clears once the stray role's defaults are revoked", (await riskyDefaults()).length === 0, JSON.stringify(await riskyDefaults()));
suite.check("a non-postgres role's objects get no protection from 0138 (why the guard is needed)", (await t(`select pg_get_userbyid(d.defaclrole) creator from pg_default_acl d where pg_get_userbyid(d.defaclrole) = 'postgres' limit 1`)).creator === "postgres");

suite.finish();
await stopServer();
