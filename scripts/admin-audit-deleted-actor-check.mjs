/** admin_audit_log shows the actor when the account is deleted (0145, security item 10, FIX-01).
 *
 * The gap: admin_audit_log resolved the actor display through public.sellers
 * only. When the account is deleted the seller row is gone (sellers.id
 * references auth.users(id) on delete cascade), so the RPC returned null and
 * /admin/audit printed an empty line. 0145 adds the auth.users fallback and,
 * when neither row exists, 'actor · ' + the first 8 characters of the id.
 *
 * This suite proves all three branches on a live database, plus the null case:
 * an audit row whose actor_id is itself null still returns null, never a
 * fallback string. The seller row is deleted first (so the user-email branch
 * is observed on its own), then the auth.users row; audit_log.actor_id has no
 * foreign key, so the audit row survives both deletes.
 */
import { startServer, stopServer, freshDb, connect, actAs, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("admin-audit-deleted-actor");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);

const S_ADMIN = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const GONE = "66666666-6666-4666-8666-666666666666";
const TARGET = "77777777-7777-4777-8777-777777777777";
const ADMIN = { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN };

try {
  // A seller whose account will be deleted. The signup trigger may already
  // have created the seller row, so the explicit insert is on-conflict.
  await o.query(
    `insert into auth.users (id, email, raw_user_meta_data) values ($1, 'gone@shop.test', '{"store_name":"متجر راحل","owner_name":"راحل","phone":"01000000003"}')`,
    [GONE],
  );
  await o.query(
    `insert into public.sellers (id, email, store_name, owner_name, phone, status) values ($1, 'gone@shop.test', 'متجر راحل', 'راحل', '01000000003', 'active') on conflict (id) do nothing`,
    [GONE],
  );
  // The audit row the RPC must keep attributing after both rows are gone.
  // Details must be non-empty and match the production order.deleted shape
  // {total, seller, status}: the sanitize trigger rejects '{}' (round 4).
  const goneRow = (
    await o.query(
      `insert into public.audit_log (action, actor_id, target_type, target_id, details) values ('order.deleted', $1, 'order', $2, jsonb_build_object('total', 0, 'seller', $3::text, 'status', 'new')) returning id`,
      [GONE, TARGET, GONE],
    )
  ).rows[0].id;
  // The actor-less case: actor_id null must stay null, never a fallback string.
  const nullRow = (
    await o.query(
      `insert into public.audit_log (action, actor_id, target_type, target_id, details) values ('order.deleted', null, 'order', $1, jsonb_build_object('total', 0, 'seller', $2::text, 'status', 'new')) returning id`,
      [TARGET, GONE],
    )
  ).rows[0].id;

  const read = async () => {
    await actAs(c, ADMIN);
    const rows = (await c.query("select * from public.admin_audit_log(200)")).rows;
    return {
      gone: rows.find((r) => r.id === goneRow),
      nullActor: rows.find((r) => r.id === nullRow),
    };
  };

  // 1. Baseline: the seller row exists, the RPC returns the seller email.
  let r = await read();
  suite.check("seller exists: actor is the seller email", r.gone?.actor_email === "gone@shop.test", String(r.gone?.actor_email));

  // 2. Seller row deleted, auth.users row still exists: the user email.
  await o.query("delete from public.sellers where id = $1", [GONE]);
  r = await read();
  suite.check("seller deleted, user exists: actor is the user email", r.gone?.actor_email === "gone@shop.test", String(r.gone?.actor_email));

  // 3. Both rows deleted: 'actor · ' + the first 8 characters of the id.
  await o.query("delete from auth.users where id = $1", [GONE]);
  r = await read();
  const fallback = `actor · ${GONE.slice(0, 8)}`;
  suite.check("account deleted: the audit row is still returned", r.gone !== undefined, String(r.gone?.id));
  suite.check("account deleted: actor is the id fallback, not empty", r.gone?.actor_email === fallback, String(r.gone?.actor_email));
  suite.check("account deleted: fallback ends with the first 8 of the id", typeof r.gone?.actor_email === "string" && r.gone.actor_email.endsWith(GONE.slice(0, 8)), String(r.gone?.actor_email));
  suite.check("account deleted: other columns unchanged", r.gone?.action === "order.deleted" && r.gone?.target_type === "order" && r.gone?.target_id === TARGET && r.gone?.details?.total === 0 && r.gone?.details?.seller === GONE && r.gone?.details?.status === "new", JSON.stringify(r.gone ?? null));

  // 4. actor_id null: the result stays null, nothing is invented.
  suite.check("actor-less row: actor stays null", r.nullActor?.actor_email === null, String(r.nullActor?.actor_email));

  // 5. The limit is unchanged.
  await actAs(c, ADMIN);
  const one = (await c.query("select * from public.admin_audit_log(1)")).rows;
  suite.check("limit still respected (p_limit=1 returns 1 row)", one.length === 1, String(one.length));
} finally {
  await c.end().catch(() => {});
  await o.end().catch(() => {});
  suite.finish({ database: info.version });
  await stopServer();
}
