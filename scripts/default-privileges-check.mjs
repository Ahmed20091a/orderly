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
suite.finish();
await stopServer();
