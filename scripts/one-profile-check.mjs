/** 0044: a login cannot be both a merchant and a buyer. Real PostgreSQL, fake data. */
import { startServer, stopServer, freshDb, connect, expectError, createSuite } from "./lib/pg-harness.mjs";
const suite = createSuite("one-profile");
await startServer();
const db = await freshDb(); const o = db.owner;
const A = "88888888-0000-4000-8000-000000000001", B = "88888888-0000-4000-8000-000000000002", C = "88888888-0000-4000-8000-000000000003";
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data) values ($1,'a@x.test',now(),'{}'),($2,'b@x.test',now(),'{}'),($3,'c@x.test',now(),'{}')`, [A, B, C]);
await o.query(`delete from public.sellers where id in ($1,$2,$3)`, [A, B, C]).catch(() => 0);
await o.query(`delete from public.customers where id in ($1,$2,$3)`, [A, B, C]).catch(() => 0);
await o.query(`insert into public.sellers (id,email,store_name) values ($1,'a@x.test','متجر')`, [A]);
await o.query(`insert into public.customers (id,email,name) values ($1,'b@x.test','عميل')`, [B]);
const e1 = await expectError(o, `insert into public.customers (id,email,name) values ('${A}','a@x.test','x')`);
suite.check("a merchant login cannot also become a buyer", /one_profile_per_login/.test(e1 ?? ""), e1 ?? "ALLOWED");
const e2 = await expectError(o, `insert into public.sellers (id,email,store_name) values ('${B}','b@x.test','x')`);
suite.check("a buyer login cannot also become a merchant", /one_profile_per_login/.test(e2 ?? ""), e2 ?? "ALLOWED");
await o.query(`insert into public.sellers (id,email,store_name) values ($1,'c@x.test','متجر ج')`, [C]);
suite.check("a fresh login can still get its one profile", true);
suite.finish();
await stopServer();
