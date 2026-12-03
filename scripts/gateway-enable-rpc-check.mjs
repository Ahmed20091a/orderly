/** 0132: seller_gateways.enabled can no longer be flipped by the raw API — only through
 * set_gateway_enabled, which re-checks auth, seller status, row existence and sealed keys.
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

// 1. the raw API path is closed: authenticated has no UPDATE(enabled) anymore
await actAs(c, { role: "authenticated", sub: A, aal: "aal1", session: SA });
const directErr = await expectError(c, `update public.seller_gateways set enabled=true where seller_id=$1 and gateway='paymob'`, [A]);
suite.check("direct API UPDATE of enabled is rejected", directErr !== null);
suite.check("the row is untouched after the rejected update", (await enabledOf(A)) === false);

// 2. the RPC enables and the 0131 trigger syncs the storefront atomically
await actAs(c, { role: "authenticated", sub: A, aal: "aal1", session: SA });
await c.query(`select public.set_gateway_enabled('paymob', true)`);
suite.check("RPC enable works for an active seller with sealed keys", (await enabledOf(A)) === true);
suite.check("enable adds the gateway to payOptions", JSON.stringify(await optsOf(A)) === '["cash","paymob"]');
await c.query(`select public.set_gateway_enabled('paymob', false)`);
suite.check("RPC disable works", (await enabledOf(A)) === false);
suite.check("disable removes the option again", JSON.stringify(await optsOf(A)) === '["cash"]');

// 3. a second seller flips only their own row (unsealed rows cannot exist: the sealed
//    column has a not-null + length check, so the function's sealed guard is depth only)
await actAs(c, { role: "authenticated", sub: B, aal: "aal1", session: SB });
await c.query(`select public.set_gateway_enabled('paymob', true)`);
suite.check("seller B enables their own gateway", (await enabledOf(B)) === true);
suite.check("seller A's row is untouched by B's call", (await enabledOf(A)) === false);

// 4. suspended sellers are refused
await actAs(c, { role: "authenticated", sub: C, aal: "aal1", session: SC });
const suspErr = await expectError(c, `select public.set_gateway_enabled('paymob', true)`);
suite.check("a suspended seller is refused", (suspErr ?? "").includes("forbidden"));

// 5. unknown gateway row is reported
await actAs(c, { role: "authenticated", sub: A, aal: "aal1", session: SA });
const nfErr = await expectError(c, `select public.set_gateway_enabled('kashier', true)`);
suite.check("an unknown gateway row is reported", (nfErr ?? "").includes("gateway_not_found"));

// 6. anonymous callers have no execute
await actAs(c, { role: "anon" });
const anonErr = await expectError(c, `select public.set_gateway_enabled('paymob', true)`);
suite.check("anonymous execute is denied", anonErr !== null);

// 7. the re-seal auto-disable still works without the enabled column grant
await actAs(c, { role: "authenticated", sub: A, aal: "aal1", session: SA });
await c.query(`select public.set_gateway_enabled('paymob', true)`);
await c.query(`update public.seller_gateways set sealed=repeat('x',40) where seller_id=$1 and gateway='paymob'`, [A]);
suite.check("re-sealing still auto-disables (trigger assignment needs no column grant)", (await enabledOf(A)) === false);
suite.check("re-seal removes the storefront option", JSON.stringify(await optsOf(A)) === '["cash"]');

await c.end();
await o.end();
await stopServer();
suite.finish();
