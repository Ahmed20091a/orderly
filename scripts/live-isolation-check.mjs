// Tenant isolation on the LIVE database, using the real signed-in role (authenticated) with two merchants' identities.
// Everything runs inside one transaction that is rolled back at the end, so nothing is kept. Needs DB_PASSWORD_FILE.
import pg from "pg";
import fs from "node:fs";
const c = new pg.Client({ host: process.env.DB_HOST ?? "aws-0-eu-west-1.pooler.supabase.com", port: 5432, database: "postgres", user: process.env.DB_USER ?? "postgres.wtbsaufjnfgscoczeksm", password: fs.readFileSync(process.env.DB_PASSWORD_FILE, "utf8").trim(), ssl: { rejectUnauthorized: false } });
await c.connect();
let failed = 0;
const out = (name, ok, got) => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}  [${got}]`); };
await c.query("begin");
const mk = async (tag) => (await c.query(`insert into auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new)
 values (gen_random_uuid(),'00000000-0000-0000-0000-000000000000','authenticated','authenticated',$1,'x',now(),'{"provider":"email","providers":["email"]}','{"store_name":"Iso ${tag}","owner_name":"Iso"}',now(),now(),'','','','') returning id`, [`orderly-iso-${tag}@example.test`])).rows[0].id;
const A = await mk("a"), B = await mk("b");
const seed = async (id, tag) => {
  const p = (await c.query("insert into products(seller_id,name,price,active) values($1,$2,50,true) returning id", [id, "p-" + tag])).rows[0].id;
  const o = (await c.query("insert into orders(seller_id,public_id,customer_name,customer_phone,customer_address,total,status,payment_status) values($1,$2,'Iso Test','01000000000','Iso address 12',100,'new','unpaid') returning id", [id, tag.padEnd(48, "0")])).rows[0].id;
  await c.query("insert into order_items(order_id,name,quantity,price) values($1,'i',1,100)", [o]);
  await c.query("insert into seller_gateways(seller_id,gateway,sealed,fields,mode,enabled) values($1,'paymob','SEALED-SECRET-0123456789-ABCDEF','{}','test',false)", [id]);
  return { p, o };
};
const a = await seed(A, "a"), b = await seed(B, "b");
await c.query("set local role authenticated");
await c.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.jwt.claim.role','authenticated', true)", [JSON.stringify({ sub: A, role: "authenticated", aal: "aal1" }), A]);
let n = 0;
const ERR = { code: "42501" }; // insufficient_privilege: covers both a missing grant and an RLS WITH CHECK violation
// Strict runner. expect is either a number (the statement must succeed and touch exactly that many rows,
// so an RLS-filtered update shows 0 and any error is a FAIL) or {code, msg?}: the statement must fail with
// exactly that SQLSTATE (and, when given, a message containing msg). Any other error or a success is a FAIL.
const run = async (label, sql, params, expect) => {
  const sp = "s" + n++;
  await c.query("savepoint " + sp);
  try {
    const r = await c.query(sql, params);
    if (typeof expect === "number") out(label, r.rowCount === expect, `rows=${r.rowCount}`);
    else out(label, false, `succeeded with rows=${r.rowCount}, expected error ${expect.code}`);
  } catch (e) {
    if (typeof expect === "number") out(label, false, `unexpected error ${e.code}: ${e.message.slice(0, 70)}`);
    else out(label, e.code === expect.code && (!expect.msg || e.message.includes(expect.msg)), `${e.code}: ${e.message.slice(0, 70)}`);
  }
  await c.query("rollback to savepoint " + sp);
};
const attacks = async (who, ME, OT, mi, th) => {
  await c.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.jwt.claim.role','authenticated', true)", [JSON.stringify({ sub: ME, role: "authenticated", aal: "aal1" }), ME]);
// reads: A sees own rows only
for (const t of ["orders", "products", "seller_gateways", "order_items", "sellers", "store_configs"]) {
  const r = await c.query(`select count(*)::int n from public.${t}`);
  const mine = await c.query(`select count(*)::int n from public.${t} where ${t === "sellers" ? "id" : t === "order_items" ? "order_id in (select id from orders where seller_id=$1)" : "seller_id"}${t === "order_items" ? "" : "=$1"}`, [ME]);
  out(`${who}: read ${t}: sees only own rows`, r.rows[0].n === mine.rows[0].n, `all=${r.rows[0].n} own=${mine.rows[0].n}`);
}
await run(who + ": update B order status", "update orders set status='cancelled' where id=$1", [th.o], 0);
await run(who + ": update B order payment_status", "update orders set payment_status='paid' where id=$1", [th.o], 0);
await run(who + ": update B order total", "update orders set total=1 where id=$1", [th.o], ERR);
await run(who + ": update B order customer data", "update orders set customer_name='x' where id=$1", [th.o], 0);
await run(who + ": delete B order", "delete from orders where id=$1", [th.o], 0);
await run(who + ": insert order for seller B", "insert into orders(seller_id,public_id,customer_name,customer_phone,customer_address,total) values($1,'c'||repeat('0',47),'Iso Test','01000000000','Iso address 12',1)", [OT], ERR);
await run(who + ": move own order to seller B", "update orders set seller_id=$1 where id=$2", [OT, mi.o], ERR);
await run(who + ": update B order_items", "update order_items set price=1 where order_id=$1", [th.o], 0);
await run(who + ": delete B order_items", "delete from order_items where order_id=$1", [th.o], 0);
await run(who + ": insert order_item into B order", "insert into order_items(order_id,name,quantity,price) values($1,'x',1,1)", [th.o], ERR);
await run(who + ": update B product price", "update products set price=1 where id=$1", [th.p], 0);
await run(who + ": update B product active", "update products set active=false where id=$1", [th.p], 0);
await run(who + ": delete B product", "delete from products where id=$1", [th.p], 0);
await run(who + ": insert product for seller B", "insert into products(seller_id,name,price) values($1,'x',1)", [OT], ERR);
await run(who + ": move own product to seller B", "update products set seller_id=$1 where id=$2", [OT, mi.p], ERR);
await run(who + ": read B gateway", "select 1 from seller_gateways where seller_id=$1", [OT], 0);
await run(who + ": update B gateway enabled", "update seller_gateways set enabled=true where seller_id=$1", [OT], 0);
await run(who + ": update B gateway sealed", "update seller_gateways set sealed='x-0123456789-0123456789-xx' where seller_id=$1", [OT], 0);
await run(who + ": delete B gateway", "delete from seller_gateways where seller_id=$1", [OT], 0);
await run(who + ": insert gateway for seller B", "insert into seller_gateways(seller_id,gateway,sealed,fields,mode,enabled) values($1,'kashier','x-0123456789-0123456789-xx','{}','test',false)", [OT], ERR);
await run(who + ": insert own gateway already enabled", "insert into seller_gateways(seller_id,gateway,sealed,fields,mode,enabled) values($1,'kashier','x-0123456789-0123456789-xx','{}','test',true)", [ME], ERR);
await run(who + ": update B seller row", "update sellers set store_name='x' where id=$1", [OT], 0);
await run(who + ": update B store_slug", "update sellers set store_slug='hijack' where id=$1", [OT], ERR);
await run(who + ": update own seller id", "update sellers set id=$1 where id=$2", [OT, ME], ERR);
await run(who + ": update own seller status", "update sellers set status='active' where id=$1", [ME], ERR);
await run(who + ": update B store_configs", "update store_configs set config='{}' where seller_id=$1", [OT], 0);
await run(who + ": insert store_configs for B", "insert into store_configs(seller_id,config) values($1,'{}')", [OT], ERR);
await run(who + ": A cannot read the order_payments of B", "select 1 from order_payments where order_id=$1", [th.o], 0);

  // positive controls: the harness really can write, so a pass above is not "everything fails"
  await run(who + ": control: update own product price", "update products set price=51 where id=$1", [mi.p], 1);
  await run(who + ": control: update own order status", "update orders set status='confirmed' where id=$1", [mi.o], 1);
  await run(who + ": control: read own order", "select 1 from orders where id=$1", [mi.o], 1);
};
await attacks("A attacks B", A, B, a, b);
await attacks("B attacks A", B, A, b, a);
await c.query("reset role");
await c.query("rollback");
console.log(failed ? `\n${failed} FAILED` : "\nall isolation checks passed (transaction rolled back, nothing kept)");
console.log("left behind:", (await c.query("select count(*)::int n from auth.users where email like 'orderly-iso-%'")).rows[0].n);
await c.end();
process.exit(failed ? 1 : 0);
