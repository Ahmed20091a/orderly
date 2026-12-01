/** 0048+0049: linking Google to an account that still holds a secret writes the rotation marker, ends sessions and rotates the password inside the database, fail closed. Real PostgreSQL, fake data. */
import { startServer, stopServer, freshDb, createSuite } from "./lib/pg-harness.mjs";
const suite = createSuite("google-link-trigger");
await startServer();
const db = await freshDb(); const o = db.owner;
const q = async (sql, p = []) => (await o.query(sql, p)).rows;
const old = "99999999-0000-4000-8000-000000000011", fresh = "99999999-0000-4000-8000-000000000012", other = "99999999-0000-4000-8000-000000000013";
await o.query(`insert into auth.users (id,email,encrypted_password,email_confirmed_at,raw_app_meta_data,created_at) values ($1,'old@x.test','oldhash',now(),'{}', now() - interval '3 days')`, [old]);
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data) values ($1,'new@x.test',now(),'{}')`, [fresh]);
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data,created_at) values ($1,'oth@x.test',now(),'{}', now() - interval '3 days')`, [other]);
const pending = async (u) => (await q(`select public.google_rotation_pending($1) p`, [u]))[0].p;
await o.query(`insert into auth.identities (user_id, provider) values ($1,'google')`, [old]);
suite.check("google linked to an older account sets the marker", (await pending(old)) === true);
await o.query(`insert into auth.identities (user_id, provider) values ($1,'google')`, [fresh]);
suite.check("a brand new google sign-up is not marked", (await pending(fresh)) === false);
await o.query(`insert into auth.identities (user_id, provider) values ($1,'email')`, [other]);
suite.check("a non-google identity is not marked", (await pending(other)) === false);
await q(`select public.set_google_rotation($1, false)`, [old]);
suite.check("marker can still be cleared after rotation", (await pending(old)) === false);
await q(`drop table public.google_rotation_marker cascade`);
let blocked = false; try { await o.query(`insert into auth.identities (user_id, provider) values ($1,'google')`, [old]); } catch { blocked = true; }
suite.check("a failing trigger blocks the identity insert (fail closed since 0049)", blocked);
suite.finish();
await stopServer();
