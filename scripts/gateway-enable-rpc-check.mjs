/** 0132/0134: seller_gateways.enabled can no longer be flipped by the raw API. Disabling goes through
 * set_gateway_enabled; enabling only through set_gateway_enabled_verified (service role), bound to the hash
 * of the sealed value the server decrypted.
 * Real PostgreSQL, fake data. */
import { startServer, stopServer, freshDb, connect, createSuite, actAs, expectError } from "./lib/pg-harness.mjs";
const suite = createSuite("gateway-enable-rpc");
await startServer();
const db = await freshDb(); const o = db.owner; const c = await connect(db.url);
const A = "99999999-0000-4000-8000-0000000000a1";
const B = "99999999-0000-4000-8000-0000000000b1";
const C = "99999999-0000-4000-8000-0000000000c1";
const SA = "99999999-0000-4000-8000-0000000000a2";
const SB = "99999999-0000-4000-8000-0000000000b2";
const SC = "99999999-0000-4000-8000-0000000000c2";
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data) values
  ($1,'a@x.test',now(),'{}'), ($2,'b@x.test',now(),'{}'), ($3,'c@x.test',now(),'{}')`, [A, B, C]);
await o.query(`insert into public.sellers (id, store_name, store_slug, status, email) values
  ($1,'متجر أ','gw-rpc-a','active','a@x.test'),
  ($2,'متجر ب','gw-rpc-b','active','b@x.test'),
  ($3,'متجر ج','gw-rpc-c','active','c@x.test') on conflict (id) do nothing`, [A, B, C]);
await o.query(`update public.sellers set status='suspended' where id=$1`, [C]);
await o.query(`insert into public.store_configs (seller_id, config) values ($1, '{"payOptions":["cash"]}'::jsonb)`, [A]);
await o.query(`insert into public.seller_gateways (seller_id, gateway, mode, sealed, enabled) values
  ($1,'paymob','test',repeat('s',24), false),
  ($2,'paymob','test',repeat('s',24), false),
  ($3,'paymob','test',repeat('s',24), false)`, [A, B, C]);
const enabledOf = async (s) => (await o.query(`select enabled from public.seller_gateways where seller_id=$1 and gateway='paymob'`, [s])).rows[0].enabled;
const optsOf = async (s) => (await o.query(`select config->'payOptions' p from public.store_configs where seller_id=$1`, [s])).rows[0].p;

const shaOf = async (s) => (await o.query(`select encode(sha256(convert_to(sealed,'UTF8')),'hex') h from public.seller_gateways where seller_id=$1 and gateway='paymob'`, [s])).rows[0].h;
const asService = () => actAs(c, { role: "service_role" });
const asSeller = (sub, session) => actAs(c, { role: "authenticated", sub, aal: "aal1", session });

// 1. the raw API path is closed: authenticated has no UPDATE(enabled)
await asSeller(A, SA);
const directErr = await expectError(c, `update public.seller_gateways set enabled=true where seller_id=$1 and gateway='paymob'`, [A]);
suite.check("direct API UPDATE of enabled is rejected", directErr !== null);
suite.check("the row is untouched after the rejected update", (await enabledOf(A)) === false);

// 2. the seller RPC can no longer enable at all
const selfEnable = await expectError(c, `select public.set_gateway_enabled('paymob', true)`);
suite.check("set_gateway_enabled(true) is refused for the seller (enable_requires_server_check)", (selfEnable ?? "").includes("enable_requires_server_check"), selfEnable ?? "ALLOWED");
suite.check("the row is still off", (await enabledOf(A)) === false);
const rpcAnon = await expectError(c, `select public.set_gateway_enabled_verified($1,'paymob',true,'x')`, [A]);
suite.check("a seller cannot call the verified enable function", rpcAnon !== null);
const sealedRead = await expectError(c, `select public.gateway_sealed_for($1,'paymob')`, [A]);
suite.check("a seller cannot read sealed through gateway_sealed_for", sealedRead !== null);

// 3. server path: hash-bound enable, trigger syncs payOptions
await asService();
await c.query(`select public.set_gateway_enabled_verified($1,'paymob',true,$2)`, [A, await shaOf(A)]);
suite.check("verified enable works with the matching hash", (await enabledOf(A)) === true);
suite.check("enable adds the gateway to payOptions", JSON.stringify(await optsOf(A)) === '["cash","paymob"]');
await asSeller(A, SA);
await c.query(`select public.set_gateway_enabled('paymob', false)`);
suite.check("seller RPC disable works", (await enabledOf(A)) === false);
suite.check("disable removes the option again", JSON.stringify(await optsOf(A)) === '["cash"]');

// 4. junk ciphertext written by the seller can never be enabled: the hash the server verified no longer matches
await o.query(`update public.seller_gateways set sealed=repeat('Q',40) where seller_id=$1`, [A]);
const goodHash = await shaOf(B); // a hash of some other, previously verified value
await asService();
const stale = await expectError(c, `select public.set_gateway_enabled_verified($1,'paymob',true,$2)`, [A, goodHash]);
suite.check("a hash from a different value is refused (sealed_changed)", (stale ?? "").includes("sealed_changed"), stale ?? "ALLOWED");
const nullHash = await expectError(c, `select public.set_gateway_enabled_verified($1,'paymob',true,null)`, [A]);
suite.check("a missing hash is refused", (nullHash ?? "").includes("sealed_changed"), nullHash ?? "ALLOWED");
suite.check("the junk-sealed gateway stays off", (await enabledOf(A)) === false);

// 5. suspended sellers and unknown rows
const suspErr = await expectError(c, `select public.set_gateway_enabled_verified($1,'paymob',true,$2)`, [C, await shaOf(C)]);
suite.check("a suspended seller is refused", (suspErr ?? "").includes("forbidden"));
const nfErr = await expectError(c, `select public.set_gateway_enabled_verified($1,'kashier',true,'x')`, [A]);
suite.check("an unknown gateway row is reported", (nfErr ?? "").includes("gateway_not_found"));

// 6. anonymous callers have no execute
await actAs(c, { role: "anon" });
suite.check("anonymous execute is denied (all three functions)", (await expectError(c, `select public.set_gateway_enabled('paymob', false)`)) !== null && (await expectError(c, `select public.set_gateway_enabled_verified($1,'paymob',true,'x')`, [A])) !== null && (await expectError(c, `select public.gateway_sealed_for($1,'paymob')`, [A])) !== null);

// 7. the re-seal auto-disable still works for an enabled gateway
await o.query(`update public.seller_gateways set sealed=repeat('s',24) where seller_id=$1`, [B]);
await asService();
await c.query(`select public.set_gateway_enabled_verified($1,'paymob',true,$2)`, [B, await shaOf(B)]);
await asSeller(B, SB);
await c.query(`update public.seller_gateways set sealed=repeat('x',40) where seller_id=$1 and gateway='paymob'`, [B]);
suite.check("re-sealing an enabled gateway auto-disables it", (await enabledOf(B)) === false);

// 8. 0137: the verified enable holds a row lock, so a concurrent change of the sealed value cannot slip in between
// the hash check and the enable update.
await o.query(`update public.seller_gateways set sealed=repeat('s',24), enabled=false where seller_id=$1`, [A]);
const verifiedHash = await shaOf(A);
const x = await connect(db.url); const y = await connect(db.url);
await actAs(x, { role: "service_role" });
await x.query("begin");
await x.query(`select public.set_gateway_enabled_verified($1,'paymob',true,$2)`, [A, verifiedHash]);
let yDone = false;
const yUpdate = y.query(`update public.seller_gateways set sealed=repeat('z',40) where seller_id=$1 and gateway='paymob'`, [A]).then(() => { yDone = true; });
await new Promise((r) => setTimeout(r, 600));
const waiting = (await o.query(`select count(*)::int n from pg_stat_activity where wait_event_type='Lock' and query like 'update public.seller_gateways set sealed=repeat(%'`)).rows[0].n;
suite.check("a concurrent re-seal waits for the verified enable's row lock", waiting === 1 && yDone === false, `waiting=${waiting} done=${yDone}`);
await x.query("commit");
await yUpdate;
const finalRow = (await o.query(`select enabled, encode(sha256(convert_to(sealed,'UTF8')),'hex') h from public.seller_gateways where seller_id=$1 and gateway='paymob'`, [A])).rows[0];
suite.check("after the interleaving, enabled=true never sits on an unverified sealed value", !(finalRow.enabled && finalRow.h !== verifiedHash), JSON.stringify({ enabled: finalRow.enabled, sameHash: finalRow.h === verifiedHash }));
suite.check("the late re-seal disabled the gateway (touch trigger), so it must be verified again", finalRow.enabled === false);
await x.end(); await y.end();

await c.end();
await o.end();
await stopServer();
suite.finish();
