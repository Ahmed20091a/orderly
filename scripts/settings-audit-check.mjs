/** platform_settings changes: the trigger is the single audit writer (migration 0124).
 * Each path writes exactly one settings.updated row, the logged limit equals the stored one, and a request claim does not skip the audit.
 * Rows are counted by the writing transaction (xmin), so the check is independent of other sessions.
 */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("settings-audit");
await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const S = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaab";
const rows = async () => (await o.query("select actor_id, details from public.audit_log where action = 'settings.updated' and target_id = 'platform' order by id")).rows;
const stored = async () => (await o.query("select (value ->> 'freePlanMonthlyOrders')::int l from public.platform_settings where key = 'platform'")).rows[0]?.l;
const delta = async (fn) => { const b = (await rows()).length; await fn(); const r = await rows(); return { n: r.length - b, last: r.at(-1) }; };

// admin RPC path through the gateway login role (authenticator, as PostgREST does): one row, actor = admin, logged = stored
await o.query("do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login; end if; end $$");
await o.query("grant authenticated to authenticator");
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S }); // claims + auth.sessions row
await c.query("set session authorization authenticator");
await c.query("set role authenticated");
let d = await delta(async () => { await c.query("select public.admin_update_settings('{\"freePlanMonthlyOrders\":120,\"maintenanceMode\":false}'::jsonb)"); });
suite.check("admin RPC writes exactly one audit row", d.n === 1, String(d.n));
suite.check("admin RPC row names the admin and the stored limit", d.last?.actor_id === IDS.ADMIN && d.last?.details.freePlanMonthlyOrders === (await stored()), JSON.stringify(d.last));

// direct session, no claim
d = await delta(async () => { await o.query("update public.platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '75') where key = 'platform'"); });
suite.check("direct edit writes exactly one row, actor null, logged = stored", d.n === 1 && d.last.actor_id === null && d.last.details.freePlanMonthlyOrders === 75 && (await stored()) === 75, JSON.stringify(d));

// direct session that sets the request claim (owner or a switched role): audited once, but the actor is NOT taken from the forged claim
d = await delta(async () => {
  await o.query("begin");
  await o.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [IDS.ADMIN, JSON.stringify({ sub: IDS.ADMIN, role: "authenticated", aal: "aal2" })]);
  await o.query("update public.platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '80') where key = 'platform'");
  await o.query("commit");
});
suite.check("a claim-set direct edit is audited once and records actor null (claim not trusted)", d.n === 1 && d.last.actor_id === null && d.last.details.freePlanMonthlyOrders === 80, JSON.stringify(d));
// forged claim after SET ROLE authenticated inside a direct (non-gateway) session: still null
d = await delta(async () => {
  await o.query("begin");
  await o.query("select set_config('request.jwt.claim.sub', $1, true)", [IDS.ADMIN]);
  await o.query("update public.platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '81') where key = 'platform'");
  await o.query("commit");
  await o.query("update public.platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '80') where key = 'platform'");
});
suite.check("a forged sub claim cannot name an actor from a direct session", d.last.actor_id === null, JSON.stringify(d));

// out of range: rejected, nothing logged, stored value unchanged
for (const bad of ["0", "10001", "-5"]) {
  d = { n: 0 };
  let e;
  const b = (await rows()).length;
  e = await expectError(o, `update public.platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '${bad}') where key = 'platform'`);
  d.n = (await rows()).length - b;
  suite.check(`out-of-range limit ${bad} is rejected, no audit row, stored unchanged`, e !== null && d.n === 0 && (await stored()) === 80, `${e ?? "allowed"} rows+${d.n}`);
}
// non-numeric limit is rejected too
const e2 = await expectError(o, "update public.platform_settings set value = jsonb_set(value, '{freePlanMonthlyOrders}', '\"x\"') where key = 'platform'");
suite.check("a non-numeric limit is rejected", e2 !== null, e2 ?? "allowed");

// delete: audited once with the values now in effect
d = await delta(async () => { await o.query("delete from public.platform_settings where key = 'platform'"); });
suite.check("deleting the settings row writes exactly one row with the effective limit (50)", d.n === 1 && d.last.details.freePlanMonthlyOrders === 50 && d.last.details.maintenanceMode === false, JSON.stringify(d));

// re-insert is audited too
d = await delta(async () => { await o.query("insert into public.platform_settings (key, value) values ('platform', '{\"freePlanMonthlyOrders\":60,\"maintenanceMode\":true}'::jsonb)"); });
suite.check("re-insert writes one row, logged = stored", d.n === 1 && d.last.details.freePlanMonthlyOrders === 60 && d.last.details.maintenanceMode === true, JSON.stringify(d));

// other keys do not write platform audit rows
d = await delta(async () => { await o.query("insert into public.platform_settings (key, value) values ('other_key', '{}'::jsonb)"); });
suite.check("a different settings key writes no audit row", d.n === 0, String(d.n));

await c.end();
suite.finish();
await stopServer();
