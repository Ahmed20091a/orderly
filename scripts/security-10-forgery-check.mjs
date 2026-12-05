/** security-10 forgery probe: BEFORE vs AFTER migration 0144.
 *
 * A direct SQL session that forges request.jwt.claim.sub must not be able to
 * name an actor on order audit rows; the gateway (authenticator) session must.
 * The script detects which code it runs against: if public.trusted_actor()
 * exists it expects the AFTER behaviour, otherwise the BEFORE behaviour.
 * Run with 0144 applied (AFTER) and with 0144 stashed (BEFORE); the raw log is
 * docs/RUNS/security-10/02-forgery-before-after.log.
 *
 * Cases (FORGED = IDS.A, a seeded merchant the direct session pretends to be):
 *   B1 direct+forged order edit   -> order.edited row (or none) + actor
 *   B2 direct+forged order delete -> order.deleted row + actor
 *   B3 direct+forged payment transition (unpaid -> paid) -> order.payment_transition row + actor
 *   G  gateway positive control (authenticator session, merchant A edits own order)
 *      -> order.edited row, actor must be the merchant id in both modes.
 */
import { startServer, stopServer, freshDb, connect, actAs, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("security-10-forgery");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const S = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaab";
const FORGED = IDS.A;

const has0144 = (await o.query("select to_regproc('public.trusted_actor') as f")).rows[0].f !== null;
const MODE = has0144 ? "AFTER (0144 applied)" : "BEFORE (0144 not present)";
console.log(`[security-10-forgery] mode: ${MODE}`);
console.log(`[security-10-forgery] server: ${info.version}`);

const mk = async (seller, payment = "unpaid") => {
  const id = (await o.query("insert into public.orders (seller_id, customer_name, customer_phone, customer_address, notes, payment_status, review_status, source) values ($1,'عميل','01011111111','عنوان','ملاحظة',$2,'accepted','manual') returning id", [seller, payment])).rows[0].id;
  await o.query("insert into public.order_items (order_id,name,quantity,price,position) values ($1,'بند 1',1,10,0)", [id]);
  return id;
};
const audits = (id) => o.query("select action, actor_id, details from public.audit_log where target_type='order' and target_id=$1 order by id", [id]);

// Forged-claim direct session on the owner connection (the 0125 probe pattern:
// claims are set inside the transaction, so they are live when the trigger fires).
const forgeTx = async (fn) => {
  await o.query("begin");
  await o.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)",
    [FORGED, JSON.stringify({ sub: FORGED, role: "authenticated", aal: "aal1" })]);
  const who = (await o.query("select session_user, current_user, auth.uid() as uid")).rows[0];
  const out = await fn();
  await o.query("commit");
  // Session hygiene (found by this probe): a local set_config + commit leaves
  // request.jwt.claims as '' on the connection, and the unguarded
  // current_setting('request.jwt.claims', true)::jsonb cast in the order triggers
  // (0084/0107/0108, pre-existing — 0144 reproduces those lines verbatim) then
  // crashes every later order UPDATE on this connection with 22P02. Reset the
  // claims to a valid empty object at session level so later cases run clean.
  await o.query("select set_config('request.jwt.claims', '{}', false), set_config('request.jwt.claim.sub', '', false)");
  return { who, out };
};

// B1 — direct + forged claim edits an order's customer_name
{
  const id = await mk(FORGED);
  const { who, out } = await forgeTx(async () => {
    await o.query("update public.orders set customer_name='عميل مزور' where id=$1", [id]);
    return null;
  });
  const rows = (await audits(id)).rows.filter((r) => r.action === "order.edited");
  console.log(`B1 session_user=${who.session_user} current_user=${who.current_user} auth.uid()=${who.uid} rows=${JSON.stringify(rows)}`);
  if (has0144) {
    suite.check("B1 AFTER: forged direct edit writes NO order.edited row (actor would be null, guard skips)", rows.length === 0, JSON.stringify(rows));
  } else {
    suite.check("B1 BEFORE: forged direct edit writes order.edited naming the forged merchant", rows.length === 1 && rows[0].actor_id === FORGED, JSON.stringify(rows));
  }
}

// B2 — direct + forged claim deletes an order
{
  const id = await mk(FORGED);
  const { who } = await forgeTx(async () => {
    await o.query("delete from public.orders where id=$1", [id]);
    return null;
  });
  const rows = (await audits(id)).rows.filter((r) => r.action === "order.deleted");
  console.log(`B2 session_user=${who.session_user} current_user=${who.current_user} auth.uid()=${who.uid} rows=${JSON.stringify(rows)}`);
  if (has0144) {
    suite.check("B2 AFTER: forged direct delete writes order.deleted with actor null", rows.length === 1 && rows[0].actor_id === null, JSON.stringify(rows));
  } else {
    suite.check("B2 BEFORE: forged direct delete writes order.deleted naming the forged merchant", rows.length === 1 && rows[0].actor_id === FORGED, JSON.stringify(rows));
  }
}

// B3 — direct + forged claim moves payment_status unpaid -> paid
{
  const id = await mk(FORGED, "unpaid");
  const { who } = await forgeTx(async () => {
    await o.query("update public.orders set payment_status='paid' where id=$1", [id]);
    return null;
  });
  const rows = (await audits(id)).rows.filter((r) => r.action === "order.payment_transition");
  console.log(`B3 session_user=${who.session_user} current_user=${who.current_user} auth.uid()=${who.uid} rows=${JSON.stringify(rows)}`);
  if (has0144) {
    suite.check("B3 AFTER: forged direct payment transition writes order.payment_transition with actor null", rows.length === 1 && rows[0].actor_id === null, JSON.stringify(rows));
  } else {
    suite.check("B3 BEFORE: forged direct payment transition writes order.payment_transition naming the forged merchant", rows.length === 1 && rows[0].actor_id === FORGED, JSON.stringify(rows));
  }
}

// G — gateway positive control: authenticator session, merchant A edits own order
{
  await o.query("do $$ begin if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator login; end if; end $$");
  await o.query("grant authenticated to authenticator");
  await actAs(c, { role: "authenticated", sub: IDS.A, aal: "aal1", session: S });
  await c.query("set session authorization authenticator");
  await c.query("set role authenticated");
  const id = await mk(IDS.A);
  const who = (await c.query("select session_user, current_user, auth.uid() as uid")).rows[0];
  await c.query("update public.orders set customer_name='عميل معدل' where id=$1", [id]);
  const rows = (await audits(id)).rows.filter((r) => r.action === "order.edited");
  console.log(`G session_user=${who.session_user} current_user=${who.current_user} auth.uid()=${who.uid} rows=${JSON.stringify(rows)}`);
  suite.check("G gateway: merchant edit via authenticator writes order.edited naming the merchant", rows.length === 1 && rows[0].actor_id === IDS.A, JSON.stringify(rows));
}

await c.end();
suite.finish({ mode: MODE });
await stopServer();
