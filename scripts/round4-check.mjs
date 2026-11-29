/** Round 4: empty audit details rejected by the database trigger. Real PostgreSQL. */
import { startServer, stopServer, freshDb, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("round4");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const ins = (action, tt, tid, details) => expectError(o, "insert into public.audit_log (action, actor_id, target_type, target_id, details) values ($1,$2,$3,$4,$5::jsonb)", [action, IDS.ADMIN, tt, tid, details === null ? null : JSON.stringify(details)]);
const emptyCases = [
  ["settings.updated", "platform_settings", "platform"],
  ["seller.status_changed", "seller", IDS.B],
  ["admin.bootstrap", "admin", IDS.ADMIN],
  ["audit.purged", "audit_log", null],
];
for (const [a, t, id] of emptyCases) {
  const x = await ins(a, t, id, {});
  suite.check(`empty details {} rejected for ${a}`, /audit_details_rejected/.test(x ?? ""), x ?? "ACCEPTED");
}
const j = await expectError(o, "insert into public.audit_log (action, actor_id, target_type, target_id, details) values ('settings.updated',$1,'platform_settings','platform','{}'::jsonb)", [IDS.ADMIN]);
suite.check("literal '{}'::jsonb rejected", /audit_details_rejected/.test(j ?? ""), j ?? "ACCEPTED");
suite.check("valid details still accepted: settings.updated", (await ins("settings.updated", "platform_settings", "platform", { freePlanMonthlyOrders: 20, maintenanceMode: false })) === null);
suite.check("valid details still accepted: seller.status_changed", (await ins("seller.status_changed", "seller", IDS.B, { status: "active" })) === null);
suite.check("valid details still accepted: admin.bootstrap", (await ins("admin.bootstrap", "admin", IDS.ADMIN, { method: "bootstrap_token" })) === null);
suite.check("valid details still accepted: audit.purged", (await ins("audit.purged", "audit_log", null, { removed: 0 })) === null);
const p = await o.query("select public.audit_log_purge(interval '90 days')");
suite.check("audit_log_purge still writes a valid (non-empty) entry", p.rows.length === 1);
await o.end();
await stopServer();
suite.finish({ database: info.version });
