/** Audit target rules (migration 0042) and the freeze function post-check, on real PostgreSQL with strict error text. */
import { startServer, stopServer, freshDb, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("audit-target");
await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const attempt = async (action, type, id, details) => {
  await o.query("savepoint s");
  try {
    await o.query("insert into public.audit_log(action, actor_id, target_type, target_id, details) values ($1,$2,$3,$4,$5::jsonb)", [action, IDS.A, type, id, JSON.stringify(details)]);
    await o.query("rollback to savepoint s");
    return "accepted";
  } catch (e) {
    await o.query("rollback to savepoint s");
    return e.message;
  }
};
await o.query("begin");
const uuid = "123e4567-e89b-12d3-a456-426614174000";
const m = { method: "email_code" };
suite.check("control: valid admin.signed_in row is accepted", (await attempt("admin.signed_in", "admin", uuid, m)) === "accepted");
suite.check("NULL target_id on admin row is refused", (await attempt("admin.signed_in", "admin", null, m)) === "audit_target_rejected");
suite.check("NULL target_type is refused", (await attempt("admin.signed_in", null, uuid, m)) === "audit_target_rejected");
suite.check("short id is refused", (await attempt("admin.signed_in", "admin", "abc", m)) === "audit_target_rejected");
suite.check("36 dashes is refused (not a UUID)", (await attempt("admin.signed_in", "admin", "-".repeat(36), m)) === "audit_target_rejected");
suite.check("uppercase UUID is refused", (await attempt("admin.signed_in", "admin", uuid.toUpperCase(), m)) === "audit_target_rejected");
suite.check("control: seller.status_changed with a UUID is accepted", (await attempt("seller.status_changed", "seller", uuid, { status: "suspended" })) === "accepted");
suite.check("NULL target_id on seller row is refused", (await attempt("seller.status_changed", "seller", null, { status: "suspended" })) === "audit_target_rejected");
suite.check("control: settings.updated target platform is accepted", (await attempt("settings.updated", "platform_settings", "platform", { maintenanceMode: true })) === "accepted");
suite.check("settings.updated with NULL target_id is refused", (await attempt("settings.updated", "platform_settings", null, { maintenanceMode: true })) === "audit_target_rejected");
// freeze functions: each exists once and has the guard
const names = ["set_store", "request_platform", "remove_platform_connection", "review_order", "save_source_step", "list_platform_connections", "list_platform_pull"];
const { rows } = await o.query(
  "select p.proname, count(*)::int n, count(*) filter (where pg_get_functiondef(p.oid) like '%seller_is_suspended%')::int g from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname = any($1) group by 1",
  [names],
);
suite.check("all 7 merchant functions exist exactly once", rows.length === 7 && rows.every((r) => r.n === 1), JSON.stringify(rows));
suite.check("all 7 carry the suspended guard", rows.every((r) => r.g === 1));
await o.query("rollback");
await o.end();
await stopServer();
suite.finish();
