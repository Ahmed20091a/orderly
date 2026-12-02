/** Admin free replacements (0086): prefix lookup, one-per-original, total 0, quota-exempt, audited. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("replacements");
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);
const c = await connect(db.url);
const S_ADMIN = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaa1";
await actAs(c, { role: "authenticated", sub: IDS.ADMIN, aal: "aal2", session: S_ADMIN });

const mkOrder = async (seller = IDS.A, review = "accepted") => {
  const row = (await o.query(
    "insert into public.orders (seller_id, customer_name, customer_phone, customer_address, governorate, channel, review_status, source, total) values ($1,'عميل تجربة','01011111111','عنوان','القاهرة','whatsapp',$2,$3,160) returning id, public_id",
    [seller, review, review === "pending" ? "storefront" : "manual"],
  )).rows[0];
  await o.query("insert into public.order_items (order_id,name,quantity,price,position) values ($1,'بند أ',2,50,0),($1,'بند ب',1,60,1)", [row.id]);
  return row;
};

// ---- lookup by tracking-code prefix
const orig = await mkOrder();
const prefix = orig.public_id.slice(0, 8);
{
  const r = (await c.query("select public.admin_lookup_order($1) r", [prefix])).rows[0].r;
  suite.check("lookup: 8-char prefix finds the order", r.publicId === orig.public_id, JSON.stringify(r).slice(0, 120));
  suite.check("lookup: store, customer, total, items, flags", r.storeName === "متجر أ" && r.customerName === "عميل تجربة" && Number(r.total) === 160 && r.items.length === 2 && r.replacedBy === null && r.isReplacement === false, JSON.stringify(r));
}
{
  const e = await expectError(c, "select public.admin_lookup_order($1)", ["zzzzzzzz"]);
  suite.check("lookup: non-hex code rejected", (e ?? "").includes("invalid_code"), e ?? "");
  const e2 = await expectError(c, "select public.admin_lookup_order($1)", ["f".repeat(48)]);
  suite.check("lookup: unknown code says order_not_found", (e2 ?? "").includes("order_not_found"), e2 ?? "");
}

// ---- creating the replacement
let rep;
{
  const r = (await c.query("select public.admin_create_replacement($1, 'damaged') r", [prefix])).rows[0].r;
  rep = (await o.query("select * from public.orders where public_id=$1", [r.publicId])).rows[0];
  suite.check("create: returns a fresh tracking code", typeof r.publicId === "string" && r.publicId !== orig.public_id && r.publicId.length === 48, r.publicId ?? "");
  suite.check("create: total 0, paid, replacement source, accepted", Number(rep.total) === 0 && rep.payment_status === "paid" && rep.source === "replacement" && rep.review_status === "accepted", `${rep.total} ${rep.payment_status} ${rep.source} ${rep.review_status}`);
  suite.check("create: tied to the original, reason stored", rep.replacement_of === orig.id && rep.replacement_reason === "damaged", `${rep.replacement_of} ${rep.replacement_reason}`);
  const items = (await o.query("select name, quantity, price from public.order_items where order_id=$1 order by position", [rep.id])).rows;
  suite.check("create: items copied", items.length === 2 && items[0].name === "بند أ" && items[1].quantity === 1, JSON.stringify(items));
  suite.check("create: customer and store copied", rep.seller_id === IDS.A && rep.customer_name === "عميل تجربة", "");
}
{
  const rows = (await o.query("select action, target_type, details from public.audit_log where action='order.replacement_created' order by id desc limit 1")).rows;
  const a = rows[0] ?? {};
  suite.check("audit: replacement row with reason + original prefix", a.target_type === "order" && a.details?.reason === "damaged" && a.details?.original === prefix, JSON.stringify(a));
  const r2 = (await c.query("select public.admin_lookup_order($1) r", [prefix])).rows[0].r;
  suite.check("lookup: original now shows its replacement", r2.replacedBy === rep.public_id, JSON.stringify(r2.replacedBy));
}

// ---- the guards
{
  const e = await expectError(c, "select public.admin_create_replacement($1, 'damaged')", [prefix]);
  suite.check("one replacement per original", (e ?? "").includes("already_replaced"), e ?? "");
  const e2 = await expectError(c, "select public.admin_create_replacement($1, 'damaged')", [rep.public_id.slice(0, 8)]);
  suite.check("no replacement of a replacement", (e2 ?? "").includes("already_replacement"), e2 ?? "");
  const pend = await mkOrder(IDS.A, "pending");
  const e3 = await expectError(c, "select public.admin_create_replacement($1, 'damaged')", [pend.public_id.slice(0, 8)]);
  suite.check("unreviewed original refused", (e3 ?? "").includes("order_not_accepted"), e3 ?? "");
  const e4 = await expectError(c, "select public.admin_create_replacement($1, 'nope')", [orig.public_id.slice(0, 8)]);
  suite.check("unknown reason refused", (e4 ?? "").includes("invalid_reason"), e4 ?? "");
}

// ---- quota: the replacement neither consumes the limit nor is blocked by it
{
  // The limit clamps to free_plan_limit_min(), so fill the month up to the real limit first.
  await o.query("update public.platform_settings set value = value || '{\"freePlanMonthlyOrders\":1}' where key='platform'");
  const limit = Number((await o.query("select public.free_plan_limit() l")).rows[0].l);
  const used = () => o.query("select count(*) n from public.orders where seller_id=$1 and review_status='accepted' and replacement_of is null and status not in ('cancelled','returned')", [IDS.A]);
  while (Number((await used()).rows[0].n) < limit) {
    await o.query("insert into public.orders (seller_id, customer_name, customer_phone, channel, source, review_status) values ($1,'زبون','01000000000','whatsapp','manual','accepted')", [IDS.A]);
  }
  const before = Number((await used()).rows[0].n);
  let e = null;
  try {
    await o.query("insert into public.orders (seller_id, customer_name, customer_phone, channel, source, review_status) values ($1,'زبون','01000000000','whatsapp','manual','accepted')", [IDS.A]);
  } catch (err) {
    e = err.message;
  }
  suite.check("quota: normal order over the limit is refused", (e ?? "").includes("free_plan_limit_reached"), e ?? "allowed!");
  const fresh = await mkOrder(IDS.B);
  const r = (await c.query("select public.admin_create_replacement($1, 'other') r", [fresh.public_id.slice(0, 8)]));
  suite.check("quota: replacement created despite a full month", typeof r.rows[0].r.publicId === "string", JSON.stringify(r.rows[0].r));
  suite.check("quota: replacement not counted in usage", Number((await used()).rows[0].n) === before, `${before} -> ${(await used()).rows[0].n}`);
}

// ---- access: nobody but an aal2 admin
{
  await actAs(c, { role: "authenticated", sub: IDS.NOADMIN });
  const e = await expectError(c, "select public.admin_lookup_order($1)", [prefix]);
  suite.check("a plain signed-in user is refused", (e ?? "").length > 0, e ?? "allowed!");
  await actAs(c, { role: "anon" });
  const e2 = await expectError(c, "select public.admin_lookup_order($1)", [prefix]);
  suite.check("anon is refused", (e2 ?? "").length > 0, e2 ?? "allowed!");
}

await c.end();
await o.end();
await stopServer(info);
suite.finish();
