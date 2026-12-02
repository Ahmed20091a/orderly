/** Support-chat lifecycle: the visitor's X ends AND permanently deletes their conversation
 * (claim-proved, any status), and the daily sweep auto-ends after a quiet window and
 * permanently deletes every ended conversation in the same run, audited, nothing left.
 */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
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

// ---- the visitor delete: any status, claim-proved, nothing left behind
let tk = await openTicket();
let e = await expectError(c, "select public.help_visitor_delete($1, $2)", [tk, "x".repeat(48)]);
suite.check("a wrong claim cannot delete", (e ?? "").includes("not_found"), e ?? "allowed");
e = await expectError(c, "select public.help_visitor_delete($1, $2)", [tk, CLAIM]);
suite.check("the visitor's X deletes even an open conversation", e === null, e ?? "blocked");
suite.check("the ticket and its messages are gone", (await thread(tk)) === undefined);

tk = await openTicket();
await c.query("select public.help_close_ticket($1, $2)", [tk, CLAIM]);
e = await expectError(c, "select public.help_visitor_delete($1, $2)", [tk, CLAIM]);
suite.check("the visitor deletes their ended conversation", e === null, e ?? "");
suite.check("the ended ticket and its messages are gone", (await thread(tk)) === undefined);

await actAs(c, { role: "authenticated", sub: "11111111-1111-4111-8111-111111111111", aal: "aal2", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaa5" });
e = await expectError(c, "select public.help_visitor_delete($1, $2)", [tk, CLAIM]);
suite.check("signed-in users cannot call the visitor delete", /permission denied/.test(e ?? ""), e ?? "allowed");

// ---- the admin's end: the closing word is kept in the audit record, the conversation is gone at once
const S_ADMIN = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaab";
tk = await openTicket("كريم");
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });
const adminAuditBefore = Number((await o.query("select count(*) n from public.audit_log")).rows[0].n);
e = await expectError(c, "select public.help_admin_end($1, 'اتفضّل، قفلنا المحادثة')", [tk]);
suite.check("the admin's end succeeds", e === null, e ?? "");
suite.check("the ended conversation is permanently deleted at once", (await thread(tk)) === undefined);
const adminAudits = (await o.query("select action, actor_id, target_type, target_id, details from public.audit_log where id > $1", [adminAuditBefore])).rows;
suite.check(
  "the admin end is audited with the closing word and no thread left",
  adminAudits.length === 1 && adminAudits[0].action === "help_ticket.deleted" && adminAudits[0].target_id === tk
    && typeof adminAudits[0].details.name === "string" && typeof adminAudits[0].details.messages === "number"
    && adminAudits[0].details.final === "اتفضّل، قفلنا المحادثة",
  JSON.stringify(adminAudits),
);
e = await expectError(c, "select public.help_admin_end($1, 'تاني')", [tk]);
suite.check("ending an already-deleted ticket fails as not_found", (e ?? "").includes("not_found"), e ?? "allowed");

// ---- the sweep: auto-end after 24 quiet hours on an answered conversation, then gone
tk = await openTicket("مريم");
await actAs(c, { role: "service_role" });
await c.query("select public.help_add_message($1, $2, 'لسه محتاجة مساعدة')", [tk, CLAIM]);
await o.query("update public.help_tickets set status = 'answered' where id = $1", [tk]);
let r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("a recently answered conversation is NOT auto-ended", r.ended === 0 && r.deleted === 0, JSON.stringify(r));
const auditBefore = Number((await o.query("select count(*) n from public.audit_log")).rows[0].n);
await o.query("update public.help_messages set created_at = now() - interval '25 hours' where ticket_id = $1", [tk]);
r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("a conversation quiet for 24h after support's reply ends itself", r.ended === 1, JSON.stringify(r));
suite.check("the auto-ended conversation is permanently deleted in the same run", r.deleted === 1 && (await thread(tk)) === undefined, JSON.stringify(r));
let audits = (await o.query("select action, actor_id, target_type, target_id, details from public.audit_log where id > $1", [auditBefore])).rows;
suite.check(
  "the sweep's delete is audited like an admin delete (no actor, strict shape)",
  audits.length === 1 && audits[0].action === "help_ticket.deleted" && audits[0].actor_id === null && audits[0].target_id === tk && typeof audits[0].details.messages === "number",
  JSON.stringify(audits),
);
r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("the sweep never ends or deletes the same conversation twice", r.ended === 0 && r.deleted === 0, JSON.stringify(r));

// ---- the sweep: an unanswered visitor never loses their ticket
const waiting = await openTicket("سارة");
await o.query("update public.help_messages set created_at = now() - interval '72 hours' where ticket_id = $1", [waiting]);
r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("a waiting conversation is never auto-ended or deleted", r.ended === 0 && r.deleted === 0 && (await thread(waiting)).status === "waiting_support", JSON.stringify(r));

// ---- the sweep: every closed conversation is deleted immediately, no retention window
await o.query("update public.help_tickets set status = 'closed', updated_at = now() - interval '4 days' where id = $1", [waiting]);
const recent = await openTicket("ليلى");
await o.query("update public.help_tickets set status = 'closed', updated_at = now() where id = $1", [recent]);
r = (await c.query("select public.help_sweep() s")).rows[0].s;
suite.check("closed conversations are deleted immediately, however recent", r.deleted === 2 && (await thread(waiting)) === undefined && (await thread(recent)) === undefined, JSON.stringify(r));

await actAs(c, { role: "authenticated", sub: "11111111-1111-4111-8111-111111111111", aal: "aal2", session: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaa5" });
e = await expectError(c, "select public.help_sweep()");
suite.check("signed-in users cannot run the sweep", /permission denied/.test(e ?? ""), e ?? "allowed");

await c.end();
await o.end();
await stopServer();
suite.finish({ database: info.version });
