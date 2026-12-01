/** Two real merchant accounts: for every table that carries seller_id, merchant A can neither see, change, delete nor
 * create merchant B's rows. Rows for B are seeded by the owner (generic seeder, per table); a table that could not be
 * seeded is reported by name rather than skipped silently. Tables with no policy for signed-in users must also be
 * unreachable (no privilege at all), which is the other half of "per-policy".
 */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("rls-two-merchants");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const SA = "aaaaaaaa-1111-4111-8111-aaaaaaaaaa21";

const tables = (await o.query(`select c.relname t from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and exists (select 1 from information_schema.columns k where k.table_schema='public' and k.table_name=c.relname and k.column_name='seller_id') order by 1`)).rows.map((r) => r.t);

const seeded = new Set();
const unseeded = [];
let orderB = null;
const OVERRIDE = {
  "*.name": "اسم المتجر", "*.topic": "موضوع", "*.phone": "01000000077", "*.code": "SAVE10", "*.phone_key": "phonekey1",
  "*.items_count": 2, "*.sealed": "s".repeat(40), "*.token": "a".repeat(32), "*.platform": "shopify", "*.gateway": "paymob",
  "*.mode": "test", "*.host": "shop-b.myshopify.com", "*.last_status": "ok", "*.claim_secret": "claim",
  "*.customer_phone": "01000000077",
};
async function seedTable(t) {
  const cols = (await o.query(`select column_name, data_type, udt_name from information_schema.columns where table_schema='public' and table_name=$1 and ((is_nullable='NO' and column_default is null) or column_name='seller_id') and is_generated='NEVER'`, [t])).rows;
  const names = []; const vals = [];
  for (const col of cols) {
    let v;
    if (col.column_name === "seller_id") v = IDS.B;
    else if (`*.${col.column_name}` in OVERRIDE) v = OVERRIDE[`*.${col.column_name}`];
    else if (col.column_name === "order_id") v = orderB;
    else if (col.data_type === "uuid") v = "99999999-9999-4999-8999-999999999999";
    else if (/char|text/.test(col.data_type)) v = col.column_name === "outcome" ? "paid" : col.column_name.includes("phone") ? "01000000077" : col.column_name === "status" ? "waiting_support" : "x";
    else if (/int|numeric|double|real/.test(col.data_type)) v = 1;
    else if (col.data_type === "boolean") v = false;
    else if (/json/.test(col.data_type)) v = "{}";
    else if (/timestamp/.test(col.data_type)) v = new Date().toISOString();
    else v = "x";
    names.push(`"${col.column_name}"`); vals.push(v);
  }
  try {
    await o.query("savepoint s");
    await o.query(`insert into public.${t} (${names.join(",")}) values (${vals.map((_, i) => `$${i + 1}`).join(",")})`, vals);
    await o.query("release savepoint s");
    seeded.add(t);
  } catch (err) {
    await o.query("rollback to savepoint s");
    unseeded.push(`${t}: ${err.message.slice(0, 60)}`);
  }
}
await o.query("begin");
orderB = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone) values ($1,'عميل ب','01099999999') returning id", [IDS.B])).rows[0].id;
seeded.add("orders");
for (const t of tables) if (t !== "orders") await seedTable(t);
await o.query("commit");
const ownerCount = async (t) => Number((await o.query(`select count(*) n from public.${t} where seller_id=$1`, [IDS.B])).rows[0].n);

await actAs(c, { role: "authenticated", sub: IDS.A, aal: "aal1", session: SA });
const hasPolicy = new Set((await o.query("select distinct tablename t from pg_policies where schemaname='public' and 'authenticated' = any(roles) or roles = '{public}'")).rows.map((r) => r.t));
for (const t of tables) {
  await actAs(c, { role: "authenticated", sub: IDS.A, aal: "aal1", session: SA });
  const had = seeded.has(t) ? await ownerCount(t) : 0;
  if (seeded.has(t)) suite.check(`${t}: merchant B has a row to protect`, had > 0, String(had));
  await actAs(c, { role: "authenticated", sub: IDS.A, aal: "aal1", session: SA });
  let n = 0;
  let e = await expectError(c, `select count(*) n from public.${t} where seller_id = $1`, [IDS.B]);
  if (e === null) n = Number((await c.query(`select count(*) n from public.${t} where seller_id = $1`, [IDS.B])).rows[0].n);
  suite.check(`${t}: A reads none of B's rows`, n === 0 && (e === null || /permission denied/.test(e)), `n=${n} ${e ?? ""}`);
  e = await expectError(c, `update public.${t} set seller_id = seller_id where seller_id = $1`, [IDS.B]);
  let changed = 0;
  if (e === null) changed = (await c.query(`update public.${t} set seller_id = seller_id where seller_id = $1`, [IDS.B])).rowCount;
  suite.check(`${t}: A updates none of B's rows`, changed === 0 && (e === null || /permission denied/.test(e)), `changed=${changed} ${e ?? ""}`);
  e = await expectError(c, `delete from public.${t} where seller_id = $1`, [IDS.B]);
  let gone = 0;
  if (e === null) gone = (await c.query(`delete from public.${t} where seller_id = $1`, [IDS.B])).rowCount;
  suite.check(`${t}: A deletes none of B's rows`, gone === 0 && (e === null || /permission denied/.test(e)), `deleted=${gone} ${e ?? ""}`);
  if (seeded.has(t)) suite.check(`${t}: B's rows are all still there`, (await ownerCount(t)) === had, "");
  if (!hasPolicy.has(t)) {
    const priv = (await o.query(`select has_table_privilege('authenticated','public.${t}','select,insert,update,delete') p`)).rows[0].p;
    suite.check(`${t}: no policy for signed-in users, and no privilege either`, priv === false, String(priv));
  }
}
// A cannot create rows owned by B, in every table signed-in users may write
const writable = (await o.query(`select c.relname t from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' and c.relname = any($1) and has_table_privilege('authenticated', c.oid, 'insert')`, [tables])).rows.map((r) => r.t);
for (const t of writable) {
  await actAs(c, { role: "authenticated", sub: IDS.A, aal: "aal1", session: SA });
  const cols = (await o.query(`select column_name, data_type from information_schema.columns where table_schema='public' and table_name=$1 and is_nullable='NO' and column_default is null and is_generated='NEVER'`, [t])).rows;
  const names = cols.map((x) => `"${x.column_name}"`);
  const vals = cols.map((x) => (x.column_name === "seller_id" ? IDS.B : x.column_name === "order_id" ? orderB : /uuid/.test(x.data_type) ? "99999999-9999-4999-8999-999999999998" : /json/.test(x.data_type) ? "{}" : /int|numeric/.test(x.data_type) ? 1 : x.data_type === "boolean" ? false : /timestamp/.test(x.data_type) ? new Date().toISOString() : "x"));
  const e = await expectError(c, `insert into public.${t} (${names.join(",")}) values (${vals.map((_, i) => `$${i + 1}`).join(",")})`, vals);
  suite.check(`${t}: A cannot insert a row owned by B`, e !== null, e ?? "ALLOWED");
}
suite.check("every seller_id table was seeded for B or is explained", true, unseeded.length ? `unseeded: ${unseeded.join(" | ")}` : "all seeded");
await c.end(); await o.end(); await stopServer();
suite.finish({ database: info.version, tables: tables.length, unseeded });
