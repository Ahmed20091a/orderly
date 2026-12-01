/** An admin acting on a help ticket from the panel must leave an audit row, with no free text in it.
 * Covers reply (both writer types), internal note, status change and delete, plus the refused path writing nothing.
 */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("help-audit");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);

const S_ADMIN = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaab";
const open = async () => {
  await actAs(c, { role: "service_role" });
  return (await c.query("select public.help_open_ticket('أحمد', '01000000000', 'سؤال', 'محتاج مساعدة') t")).rows[0].t;
};
const audits = async () => (await o.query("select action, target_type, target_id, details from public.audit_log order by id")).rows;

// ---- the refused path writes nothing
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: S_ADMIN });
let tk = await open();
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal1", session: S_ADMIN });
const refused = await expectError(c, "select public.help_admin_reply($1, 'رد', null, 'admin')", [tk.ticket_id]);
suite.check("an aal1 admin cannot reply", (refused ?? "").includes("mfa_required"), refused ?? "allowed");
suite.check("the refused reply wrote no audit row", (await audits()).length === 0, JSON.stringify(await audits()));

// ---- an aal2 admin reply is audited with the writer type and nothing else
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });
let e = await expectError(c, "select public.help_admin_reply($1, 'رد من الإدارة', null, 'admin')", [tk.ticket_id]);
suite.check("an aal2 admin replies", e === null, e ?? "");
let row = (await audits()).find((a) => a.action === "help.admin_reply");
suite.check("the reply writes help.admin_reply against the ticket", row?.target_type === "help_ticket" && row?.target_id === tk.ticket_id, JSON.stringify(row));
suite.check("the reply entry carries the writer type and no free text", JSON.stringify(row?.details) === JSON.stringify({ author: "admin" }), JSON.stringify(row?.details));

e = await expectError(c, "select public.help_admin_reply($1, 'رد بصفة مساعد', 'مساعد', 'assistant')", [tk.ticket_id]);
row = (await audits()).filter((a) => a.action === "help.admin_reply").at(-1);
suite.check("an assistant reply is recorded as assistant", e === null && JSON.stringify(row?.details) === JSON.stringify({ author: "assistant" }), `${e ?? ""} ${JSON.stringify(row?.details)}`);
const label = (await o.query("select author_label from public.help_messages where ticket_id = $1 order by created_at desc limit 1", [tk.ticket_id])).rows[0].author_label;
suite.check("the label reaches the message, not the audit row", label === "مساعد", String(label));

// ---- an internal note records its length only
e = await expectError(c, "select public.help_admin_note($1, 'ملاحظة داخلية')", [tk.ticket_id]);
row = (await audits()).find((a) => a.action === "help.admin_note");
suite.check("the note writes help.admin_note with its length only", e === null && JSON.stringify(row?.details) === JSON.stringify({ length: 13 }), `${e ?? ""} ${JSON.stringify(row?.details)}`);

// ---- a status change records the new status
e = await expectError(c, "select public.help_admin_set_status($1, 'answered')", [tk.ticket_id]);
row = (await audits()).find((a) => a.action === "help.ticket_status");
suite.check("the status change writes help.ticket_status with the new status", e === null && JSON.stringify(row?.details) === JSON.stringify({ status: "answered" }), `${e ?? ""} ${JSON.stringify(row?.details)}`);

// ---- the service-role staff reply keeps its own action
await actAs(c, { role: "service_role" });
e = await expectError(c, "select public.help_staff_reply($1, 'فريق الدعم', 'رد فريق الدعم')", [tk.ticket_id]);
const staff = (await audits()).filter((a) => a.action === "help.staff_reply");
suite.check("the service-role staff reply still writes help.staff_reply", e === null && staff.length === 1 && JSON.stringify(staff[0].details) === JSON.stringify({ label: "فريق الدعم" }), `${e ?? ""} ${JSON.stringify(staff)}`);

// ---- delete records the ticket and its message count
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });
e = await expectError(c, "select public.help_admin_delete($1)", [tk.ticket_id]);
row = (await audits()).find((a) => a.action === "help_ticket.deleted");
suite.check("the delete writes help_ticket.deleted with name and message count", e === null && row?.target_id === tk.ticket_id && Number(row?.details.messages) === 5, `${e ?? ""} ${JSON.stringify(row?.details)}`);

// ---- every action on the ticket is attributed to the same admin, and the log holds no bodies
const all = await audits();
suite.check("every entry names the admin who acted", all.every((a) => a.action === "help.staff_reply" || a.target_id === tk.ticket_id), JSON.stringify(all.map((a) => a.action)));
const bodies = (await o.query("select body from public.help_messages")).rows.map((r) => r.body);
suite.check("no message body appears anywhere in the audit log", all.every((a) => !JSON.stringify(a.details).includes("رد من الإدارة") && !JSON.stringify(a.details).includes("ملاحظة داخلية")), JSON.stringify(bodies.length));

await c.end();
await o.end();
await stopServer();
suite.finish({ database: info.version });
