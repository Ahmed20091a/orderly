/** Executes the production read-only audit SQL against a freshly migrated and seeded local PostgreSQL database. */
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { startServer, stopServer, freshDb, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("data-audit");
let db;
try {
  const info = await startServer();
  db = await freshDb();
  const o = db.owner;
  await seed(o);

  const testSeller = "44444444-4444-4444-8444-444444444444";
  await o.query(
    "insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)",
    [testSeller, "audit-fixture@shop.test", JSON.stringify({ store_name: "متجر اختبار CI" })],
  );

  const inserted = await o.query(
    `insert into public.orders (seller_id, customer_name, customer_phone, total)
     select $1, 'Fixture customer', '01000000000', 0
     from generate_series(1, 50)
     returning id`,
    [testSeller],
  );
  await o.query(
    `insert into public.orders (seller_id, customer_name, customer_phone, total)
     values ($1, 'Regular customer', '01000000001', 0)`,
    [IDS.A],
  );
  await o.query(
    `insert into public.order_payments
       (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
     values ($1, $2, 'fixture', 'audit-fixture-paid', 0, 'paid')`,
    [inserted.rows[0].id, testSeller],
  );

  const auditPath = resolve("scripts/data-audit-readonly.sql");
  // Run the production audit SQL exactly as committed.
  const output = execFileSync(
    "psql",
    [db.url, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-A", "-t", "-F", "|", "-f", auditPath],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );

  // Independent negative control: this separate psql session must reject a
  // write inside an explicit READ ONLY transaction. It does not append to,
  // depend on, or alter the audit SQL file or its transaction boundaries.
  let writeAttemptRejected = false;
  let writeAttemptDiagnostic = "";
  try {
    execFileSync(
      "psql",
      [
        db.url, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-A", "-t", "-F", "|",
        "-c",
        "BEGIN READ ONLY; UPDATE public.orders SET total = total WHERE false; ROLLBACK;",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch (error) {
    const stderr = error.stderr?.toString() ?? "";
    const stdout = error.stdout?.toString() ?? "";
    writeAttemptDiagnostic = (stderr || stdout || error.message || "").trim();
    writeAttemptRejected = /cannot execute UPDATE in a read-only transaction/i.test(writeAttemptDiagnostic);
  }

  const rows = output.trim().split("\n").filter(Boolean).map((line) => {
    const [name, countText, sample] = line.split("|");
    if (!name || !/^\d+$/.test(countText ?? "") || sample === undefined) {
      throw new Error(`Malformed audit output row: ${line}`);
    }
    return { name, count: Number(countText), sample };
  });

  suite.check("audit SQL executes with psql ON_ERROR_STOP=1", rows.length > 0, `rows=${rows.length}`);
  suite.check("read-only negative control rejects UPDATE independently of audit SQL",
    writeAttemptRejected,
    writeAttemptDiagnostic || "write attempt unexpectedly succeeded");
  suite.check("table totals include all seven required tables", [
    "orders", "sellers", "products", "order_items", "order_payments", "leads", "customers",
  ].every((table) => rows.some((row) => row.name === `table total: ${table}`)));
  suite.check("sample counts use N of total for every nonzero finding", rows
    .filter((row) => !row.name.startsWith("table total:") && row.count > 0)
    .every((row) => new RegExp(`^[1-5] of ${row.count}: `).test(row.sample)));
  suite.check("zero-result findings print 0 of 0", rows
    .filter((row) => !row.name.startsWith("table total:") && row.count === 0)
    .every((row) => row.sample === "0 of 0"));
  const testOrders = rows.find((row) => row.name === "test-data: orders owned by candidate test sellers");
  suite.check("Arabic test marker and 80% volume heuristic flag the fixture seller orders",
    testOrders?.count === 50 && /^5 of 50: /.test(testOrders.sample),
    testOrders ? `count=${testOrders.count}; sample=${testOrders.sample}` : "finding missing");
  const unpaidPaid = rows.find((row) => row.name === "money: unpaid order with paid payment");
  suite.check("unpaid order with paid payment is detected", unpaidPaid?.count === 1,
    unpaidPaid ? `count=${unpaidPaid.count}` : "finding missing");
  const totals = Object.fromEntries(rows.filter((row) => row.name.startsWith("table total:"))
    .map((row) => [row.name.replace("table total: ", ""), row.count]));
  suite.check("table totals are numeric and include seeded rows",
    totals.orders === 51 && totals.sellers >= 5 && totals.order_payments === 1,
    JSON.stringify(totals));
  suite.finish({ database: info.version });
} catch (error) {
  suite.check("data audit self-test completes", false, error instanceof Error ? error.message : String(error));
  suite.finish();
  process.exitCode = 1;
} finally {
  await stopServer();
}
