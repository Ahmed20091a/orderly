/** Support-chat lifecycle: visitor X-delete (claim-proved, ended conversations only), the daily
 * sweep's auto-end after a quiet window and the retention delete that leaves nothing behind.
 */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("help-lifecycle");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);

const CLAIM = "c".repeat(48);
const openTicket = async (name = "أحمد") => {
  await actAs(c, { role: "service_role" });
  const t = (await c.query("select public.help_open_ticket($1, '01000000000', 'سؤال', 'محتاج مساعدة') t", [name])).rows[0].t;
  await o.query("update public.help_tickets set claim_secret = $1 where id = $2", [CLAIM, t.ticket_id]);
  return t.ticket_id;
};
const thread = async (id) => (await o.query("select status, (select count(*) from public.help_messages m where m.ticket_id = t.id) msgs from public.help_tickets t where t.id = $1", [id])).rows[0];

// ---- the visitor delete: ended conversations only, claim-proved, nothing left behind
let tk = await openTicket();
let e = await expectError(c, "select public.help_visitor_delete($1, $2)", [tk, CLAIM]);
suite.check("an open conversation cannot be visitor-deleted", (e ?? "").includes("not_found"), e ?? "allowed");
e = await expectError(c, "select public.help_visitor_delete($1, $2)", [tk, "x".repeat(48)]);
suite.check("a wrong claim cannot delete", (e ?? "").includes("not_found"), e ?? "allowed");
await c.query("select public.help_close_ticket($1, $2)", [tk, CLAIM]);
e = await expectError(c, "select public.help_visitor_delete($1, $2)", [tk, CLAIM]);
suite.check("the visitor deletes their ended conversation", e === null, e ?? "");
suite.check("the ticket and its messages are gone", (await thread(tk)) === undefined);

await actAs(c, { role: "authenticated", sub: "11111111-1111-4111-8111-111111111111", aal: "aal2", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaa5" });
e = await expectError(c, "select public.help_visitor_delete($1, $2)", [tk, CLAIM]);
suite.check("signed-in users cannot call the visitor delete", /permission denied/.test(e ?? ""), e ?? "allowed");

// ---- the sweep: auto-end after 24 quiet hours on an answered conversation
tk = await openTicket("مريم");
await actAs(c, { role: "service_role" });
await c.query("select public.help_add_message($1, $2, 'لسه محتاجة مساعدة')", [tk, CLAIM]);
await o.query("update public.help_tickets set status = 'answered' where id = $1", [tk]);
let r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("a recently answered conversation is NOT auto-ended", r.ended === 0, JSON.stringify(r));
await o.query("update public.help_messages set created_at = now() - interval '25 hours' where ticket_id = $1", [tk]);
r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("a conversation quiet for 24h after support's reply ends itself", r.ended === 1, JSON.stringify(r));
let th = await thread(tk);
suite.check("the auto-end marks it closed with the closing line", th.status === "closed" && Number(th.msgs) === 3, JSON.stringify(th));
await o.query("update public.help_tickets set status = 'answered' where id = $1", [tk]);
r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("the sweep never ends the same conversation twice", r.ended === 0 && Number((await thread(tk)).msgs) === 3, JSON.stringify(r));

// ---- the sweep: an unanswered visitor never loses their ticket
const waiting = await openTicket("سارة");
await o.query("update public.help_messages set created_at = now() - interval '72 hours' where ticket_id = $1", [waiting]);
r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("a waiting conversation is never auto-ended or deleted", r.ended === 0 && r.deleted === 0 && (await thread(waiting)).status === "waiting_support", JSON.stringify(r));

// ---- the sweep: retention delete 3 days after the end, audited, nothing left
await o.query("update public.help_tickets set status = 'closed', updated_at = now() - interval '4 days' where id = $1", [tk]);
const auditBefore = Number((await o.query("select count(*) n from public.audit_log")).rows[0].n);
r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("an ended conversation is deleted after the retention window", r.deleted === 1, JSON.stringify(r));
suite.check("the deleted ticket and its messages are gone", (await thread(tk)) === undefined);
const audits = (await o.query("select action, actor_id, target_type, target_id, details from public.audit_log where id > $1", [auditBefore])).rows;
suite.check(
  "the sweep's delete is audited like an admin delete (no actor, strict shape)",
  audits.length === 1 && audits[0].action === "help_ticket.deleted" && audits[0].actor_id === null && audits[0].target_id === tk && typeof audits[0].details.messages === "number",
  JSON.stringify(audits),
);

// a recently ended conversation survives the sweep
const recent = await openTicket("ليلى");
await o.query("update public.help_tickets set status = 'closed', updated_at = now() - interval '2 days' where id = $1", [recent]);
r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("a conversation inside the retention window is kept", r.deleted === 0 && (await thread(recent)).status === "closed", JSON.stringify(r));

await actAs(c, { role: "authenticated", sub: "11111111-1111-4111-8111-111111111111", aal: "aal2", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaa5" });
e = await expectError(c, "select public.help_sweep()");
suite.check("signed-in users cannot run the sweep", /permission denied/.test(e ?? ""), e ?? "allowed");

await c.end();
await o.end();
await stopServer();
suite.finish({ database: info.version });
