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
const run = async (label, sql, params, expectRows) => {
  const sp = "s" + n++;
  await c.query("savepoint " + sp);
  try {
    const r = await c.query(sql, params);
    out(label, r.rowCount === expectRows, `rows=${r.rowCount}`);
  } catch (e) {
    out(label, true, "blocked by permission or policy: " + e.message.slice(0, 60));
  }
  await c.query("rollback to savepoint " + sp);
};
// reads: A sees own rows only
for (const t of ["orders", "products", "seller_gateways", "order_items", "sellers", "store_configs"]) {
  const r = await c.query(`select count(*)::int n from public.${t}`);
  const mine = await c.query(`select count(*)::int n from public.${t} where ${t === "sellers" ? "id" : t === "order_items" ? "order_id in (select id from orders where seller_id=$1)" : "seller_id"}${t === "order_items" ? "" : "=$1"}`, [A]);
  out(`read ${t}: A sees only own rows`, r.rows[0].n === mine.rows[0].n, `all=${r.rows[0].n} own=${mine.rows[0].n}`);
}
await run("update B order status", "update orders set status='cancelled' where id=$1", [b.o], 0);
await run("update B order payment_status", "update orders set payment_status='paid' where id=$1", [b.o], 0);
await run("update B order total", "update orders set total=1 where id=$1", [b.o], 0);
await run("update B order customer data", "update orders set customer_name='x' where id=$1", [b.o], 0);
await run("delete B order", "delete from orders where id=$1", [b.o], 0);
await run("insert order for seller B", "insert into orders(seller_id,public_id,customer_name,customer_phone,customer_address,total) values($1,'c'||repeat('0',47),'Iso Test','01000000000','Iso address 12',1)", [B], "error");
await run("move own order to seller B", "update orders set seller_id=$1 where id=$2", [B, a.o], "error");
await run("update B order_items", "update order_items set price=1 where order_id=$1", [b.o], 0);
await run("delete B order_items", "delete from order_items where order_id=$1", [b.o], 0);
await run("insert order_item into B order", "insert into order_items(order_id,name,quantity,price) values($1,'x',1,1)", [b.o], "error");
await run("update B product price", "update products set price=1 where id=$1", [b.p], 0);
await run("update B product active", "update products set active=false where id=$1", [b.p], 0);
await run("delete B product", "delete from products where id=$1", [b.p], 0);
await run("insert product for seller B", "insert into products(seller_id,name,price) values($1,'x',1)", [B], "error");
await run("move own product to seller B", "update products set seller_id=$1 where id=$2", [B, a.p], "error");
await run("read B gateway", "select 1 from seller_gateways where seller_id=$1", [B], 0);
await run("update B gateway enabled", "update seller_gateways set enabled=true where seller_id=$1", [B], 0);
await run("update B gateway sealed", "update seller_gateways set sealed='x-0123456789-0123456789-xx' where seller_id=$1", [B], 0);
await run("delete B gateway", "delete from seller_gateways where seller_id=$1", [B], 0);
await run("insert gateway for seller B", "insert into seller_gateways(seller_id,gateway,sealed,fields,mode,enabled) values($1,'kashier','x-0123456789-0123456789-xx','{}','test',false)", [B], "error");
await run("insert own gateway already enabled", "insert into seller_gateways(seller_id,gateway,sealed,fields,mode,enabled) values($1,'kashier','x-0123456789-0123456789-xx','{}','test',true)", [A], "error");
await run("update B seller row", "update sellers set store_name='x' where id=$1", [B], 0);
await run("update B store_slug", "update sellers set store_slug='hijack' where id=$1", [B], 0);
await run("update own seller id", "update sellers set id=$1 where id=$2", [B, A], "error");
await run("update own seller status", "update sellers set status='active' where id=$1", [A], "error");
await run("update B store_configs", "update store_configs set config='{}' where seller_id=$1", [B], 0);
await run("insert store_configs for B", "insert into store_configs(seller_id,config) values($1,'{}')", [B], "error");
await run("A cannot read the order_payments of B", "select 1 from order_payments where order_id=$1", [b.o], 0);
await c.query("reset role");
await c.query("rollback");
console.log(failed ? `\n${failed} FAILED` : "\nall isolation checks passed (transaction rolled back, nothing kept)");
console.log("left behind:", (await c.query("select count(*)::int n from auth.users where email like 'orderly-iso-%'")).rows[0].n);
await c.end();
process.exit(failed ? 1 : 0);
