/** Public-tracking privacy tests against the real get_public_order function. */
import { readFileSync } from "node:fs";
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite, IDS } from "./lib/pg-harness.mjs";
import { seed } from "./lib/seed.mjs";

const suite = createSuite("tracking-privacy");
const fields = JSON.parse(readFileSync(new URL("../src/lib/public-order-fields.json", import.meta.url), "utf8"));
const info = await startServer();
const db = await freshDb();
const o = db.owner;
await seed(o);

// Sentinels: values that must never appear in the public payload.
const S = {
  notes: "SENTINEL-INTERNAL-NOTE-91",
  address: "SENTINEL-ADDRESS-STREET-77",
  customerPhone: "01555000999",
  sellerEmail: "a@shop.test",
  itemPrice: "98765.43",
  sellerPhone: "01099988877",
};
await o.query("update public.sellers set phone=$1, whatsapp='' where id=$2", [S.sellerPhone, IDS.A]);
const ord = (
  await o.query(
    `insert into public.orders (seller_id, customer_name, customer_phone, customer_address, notes, payment_method, status)
     values ($1,'منى عبد الرحمن',$2,$3,$4,'instapay','confirmed') returning id, public_id`,
    [IDS.A, S.customerPhone, S.address, S.notes],
  )
).rows[0];
await o.query("insert into public.order_items (order_id,name,quantity,price,position) values ($1,'قميص',2,$2,0),($1,'حزام',1,10,1)", [ord.id, S.itemPrice]);

const c = await connect(db.url);
await actAs(c, { role: "service_role" });
const get = async (token) => (await c.query("select public.get_public_order($1) p", [token])).rows[0].p;

let p = await get(ord.public_id);
const text = JSON.stringify(p);
suite.check("top-level keys equal the allowlist exactly", JSON.stringify(Object.keys(p).sort()) === JSON.stringify([...fields.top].sort()), Object.keys(p).join());
suite.check("item keys equal the allowlist exactly (name, quantity)", p.items.every((i) => JSON.stringify(Object.keys(i).sort()) === JSON.stringify([...fields.item].sort())));
for (const [label, value] of Object.entries(S)) {
  suite.check(`sentinel "${label}" does not appear anywhere in the payload`, !text.includes(value));
}
for (const key of ["notes", "customerPhone", "customerAddress", "customer_address", "paymentMethod", "sellerId", "seller_id", "email", "price", "id"]) {
  suite.check(`payload has no "${key}" key at any level`, !new RegExp(`"${key}"\\s*:`).test(text));
}
suite.check("customer name is masked (first name + initial)", p.customerName === "منى ع.", p.customerName);
suite.check("store contact is hidden by default (seller has not opted in)", p.storePhone === null);
suite.check("items keep names and quantities, in order", p.items.map((i) => `${i.name}x${i.quantity}`).join() === "قميصx2,حزامx1");
suite.check("total is the only money value (product decision, see SECURITY.md)", Number(p.total) === 2 * Number(S.itemPrice) + 10);

await o.query("update public.sellers set show_contact_on_tracking=true where id=$1", [IDS.A]);
p = await get(ord.public_id);
suite.check("after the seller opts in, the contact (phone fallback) is shown", p.storePhone === S.sellerPhone, String(p.storePhone));
suite.check("opt-in still exposes nothing else", JSON.stringify(Object.keys(p).sort()) === JSON.stringify([...fields.top].sort()));
await o.query("update public.sellers set show_contact_on_tracking=false where id=$1", [IDS.A]);

suite.check("unknown token returns null", (await get("a".repeat(48))) === null);
suite.check("short / malformed tokens return null (no SQL error, no enumeration)", (await get("abc")) === null && (await get("../etc/passwd")) === null && (await get("' or 1=1 --")) === null);
suite.check("uppercase variant of a real token does not match", (await get(ord.public_id.toUpperCase())) === null);
await o.query("update public.sellers set status='suspended' where id=$1", [IDS.A]);
suite.check("orders of a suspended seller are not public", (await get(ord.public_id)) === null);
await o.query("update public.sellers set status='active' where id=$1", [IDS.A]);

const names = [["سارة", "سارة"], ["  أحمد   محمد  ", "أحمد م."], ["", ""], ["John Ronald Reuel Tolkien", "John R."]];
for (const [input, want] of names) {
  const got = (await o.query("select public.mask_customer_name($1) m", [input])).rows[0].m;
  suite.check(`mask_customer_name(${JSON.stringify(input)}) = ${JSON.stringify(want)}`, got === want, got);
}

// who may call it
for (const who of [{ role: "anon" }, { role: "authenticated", sub: IDS.B }]) {
  await actAs(c, who);
  const e = await expectError(c, "select public.get_public_order($1)", [ord.public_id]);
  suite.check(`${who.role} cannot call get_public_order directly`, /permission denied/.test(e ?? ""), e ?? "allowed");
}
await actAs(c, { role: "anon" });
const direct = await expectError(c, "select customer_phone from public.orders");
suite.check("anon cannot select orders directly either", /permission denied/.test(direct ?? ""), direct ?? "");

await c.end();
await o.end();
await stopServer();
suite.finish({ database: info.version });
