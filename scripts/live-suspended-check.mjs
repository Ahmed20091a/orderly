// Suspended-merchant freeze on the LIVE database, real signed-in role, one throwaway merchant, all rolled back. Needs DB_PASSWORD_FILE.
import pg from "pg";
import fs from "node:fs";
const c = new pg.Client({ host: process.env.DB_HOST ?? "aws-0-eu-west-1.pooler.supabase.com", port: 5432, database: "postgres", user: process.env.DB_USER ?? "postgres.wtbsaufjnfgscoczeksm", password: fs.readFileSync(process.env.DB_PASSWORD_FILE, "utf8").trim(), ssl: { rejectUnauthorized: false } });
await c.connect();
let failed = 0;
const out = (name, ok, got) => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}  [${got}]`); };
await c.query("begin");
const A = (await c.query(`insert into auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new)
 values (gen_random_uuid(),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','orderly-iso-susp@example.test','x',now(),'{"provider":"email","providers":["email"]}','{"store_name":"Iso susp","owner_name":"Iso"}',now(),now(),'','','','') returning id`)).rows[0].id;
await c.query("insert into products(seller_id,name,price,active) values($1,'p',50,true)", [A]);
const o = (await c.query("insert into orders(seller_id,public_id,customer_name,customer_phone,customer_address,total,status,payment_status) values($1,repeat('9',48),'Iso Test','01000000000','Iso address 12',100,'new','unpaid') returning id", [A])).rows[0].id;
let n = 0;
const as = async () => { await c.query("set local role authenticated"); await c.query("select set_config('request.jwt.claims',$1,true), set_config('request.jwt.claim.sub',$2,true), set_config('request.jwt.claim.role','authenticated',true)", [JSON.stringify({ sub: A, role: "authenticated", aal: "aal1" }), A]); };
const owner = async (sql, p = []) => { await c.query("reset role"); return c.query(sql, p); };
const probe = async (label, sql, params, expect) => {
  const sp = "p" + n++;
  await c.query("savepoint " + sp);
  try {
    const r = await c.query(sql, params);
    out(label, typeof expect === "number" && r.rowCount === expect, `rows=${r.rowCount}`);
  } catch (e) {
    out(label, typeof expect === "object" && e.code === expect.code && (!expect.msg || e.message.includes(expect.msg)), `${e.code}: ${e.message.slice(0, 60)}`);
  }
  await c.query("rollback to savepoint " + sp);
};
await as();
await probe("control (active): read own orders", "select 1 from orders", [], 1);
await probe("control (active): update own product", "update products set price=51", [], 1);
await owner("update sellers set status='suspended' where id=$1", [A]);
await as();
await probe("suspended: read orders", "select 1 from orders", [], 0);
await probe("suspended: read products", "select 1 from products", [], 0);
await probe("suspended: update product", "update products set price=52", [], 0);
await probe("suspended: delete order", "delete from orders where id=$1", [o], 0);
await probe("suspended: insert product", "insert into products(seller_id,name,price) values($1,'x',1)", [A], { code: "42501" });
await probe("suspended: edit profile", "update sellers set store_name='x' where id=$1", [A], 0);
await probe("suspended: read own seller row", "select 1 from sellers where id=$1", [A], 1);
await probe("suspended: set_store", "select public.set_store('susp-zzz', true)", [], { code: "P0001", msg: "seller_suspended" });
await probe("suspended: review_order", "select public.review_order($1::uuid,'accept')", [o], { code: "P0001", msg: "seller_suspended" });
await probe("suspended: reactivate itself", "update sellers set status='active' where id=$1", [A], { code: "42501" });
await owner("update sellers set status='active' where id=$1", [A]);
await as();
await probe("reactivated: read orders", "select 1 from orders", [], 1);
await c.query("reset role");
await c.query("rollback");
console.log(failed ? `\n${failed} FAILED` : "\nall live suspended checks passed (rolled back, nothing kept)");
console.log("left behind:", (await c.query("select count(*)::int n from auth.users where email like 'orderly-iso-%'")).rows[0].n);
await c.end();
process.exit(failed ? 1 : 0);
