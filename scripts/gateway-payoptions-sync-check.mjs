/** 0131: any flip of seller_gateways.enabled (app, SQL ops, or the re-seal auto-disable) keeps
 * store_configs.payOptions in sync atomically — the storefront can never offer or lose a gateway
 * out of step with its switch. Real PostgreSQL, fake data. */
import { startServer, stopServer, freshDb, createSuite } from "./lib/pg-harness.mjs";
const suite = createSuite("gateway-payoptions-sync");
await startServer();
const db = await freshDb(); const o = db.owner;
const S = "99999999-0000-4000-8000-000000000031";
const S2 = "99999999-0000-4000-8000-000000000032";
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data) values ($1,'sync@x.test',now(),'{}')`, [S]);
await o.query(`insert into public.sellers (id, store_name, store_slug, status, email) values ($1,'متجر مزامنة','gw-sync-s','active','sync@x.test') on conflict (id) do nothing`, [S]);
await o.query(`insert into public.store_configs (seller_id, config) values ($1, '{"payOptions":["cash"]}'::jsonb)`, [S]);
await o.query(`insert into public.seller_gateways (seller_id, gateway, mode, sealed, enabled) values ($1,'paymob','test',repeat('s',24), false)`, [S]);
const opts = async () => (await o.query(`select config->'payOptions' p from public.store_configs where seller_id=$1`, [S])).rows[0].p;

suite.check("a disabled gateway stays off the storefront", JSON.stringify(await opts()) === '["cash"]');
await o.query(`update public.seller_gateways set enabled=true where seller_id=$1 and gateway='paymob'`, [S]);
suite.check("a plain SQL re-enable adds the gateway to payOptions", JSON.stringify(await opts()) === '["cash","paymob"]');
await o.query(`update public.seller_gateways set enabled=false where seller_id=$1 and gateway='paymob'`, [S]);
suite.check("a plain SQL disable removes it", JSON.stringify(await opts()) === '["cash"]');
await o.query(`update public.seller_gateways set enabled=true where seller_id=$1 and gateway='paymob'`, [S]);
await o.query(`update public.seller_gateways set sealed=repeat('x',40) where seller_id=$1 and gateway='paymob'`, [S]);
const row = (await o.query(`select enabled from public.seller_gateways where seller_id=$1 and gateway='paymob'`, [S])).rows[0];
suite.check("re-sealing still auto-disables the gateway", row.enabled === false);
suite.check("re-sealing removes it from payOptions in the same statement", JSON.stringify(await opts()) === '["cash"]');
await o.query(`update public.seller_gateways set enabled=true where seller_id=$1 and gateway='paymob'`, [S]);
suite.check("re-enable after a re-seal restores the storefront option (the original desync)", JSON.stringify(await opts()) === '["cash","paymob"]');
await o.query(`update public.seller_gateways set enabled=true where seller_id=$1 and gateway='paymob'`, [S]);
suite.check("re-enabling twice never duplicates the option", JSON.stringify(await opts()) === '["cash","paymob"]');
await o.query(`delete from public.seller_gateways where seller_id=$1 and gateway='paymob'`, [S]);
await o.query(`insert into public.seller_gateways (seller_id, gateway, mode, sealed, enabled) values ($1,'paymob','test',repeat('s',24), true)`, [S]);
suite.check("inserting an already-enabled gateway adds its option", JSON.stringify(await opts()) === '["cash","paymob"]');
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data) values ($1,'sync2@x.test',now(),'{}')`, [S2]);
await o.query(`insert into public.sellers (id, store_name, store_slug, status, email) values ($1,'متجر مزامنة ٢','gw-sync-s2','active','sync2@x.test') on conflict (id) do nothing`, [S2]);
let ok = true;
try { await o.query(`insert into public.seller_gateways (seller_id, gateway, mode, sealed, enabled) values ($1,'paymob','test',repeat('s',24), true)`, [S2]); } catch { ok = false; }
suite.check("a seller with no store_configs row does not error the gateway insert", ok);
suite.finish();
await stopServer();
