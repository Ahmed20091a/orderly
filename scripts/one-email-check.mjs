/** One account per mailbox, on real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, expectError, createSuite } from "./lib/pg-harness.mjs";

const suite = createSuite("one-email");
await startServer();
const db = await freshDb();
const o = db.owner;
const uid = (n) => `cccccccc-0000-4000-8000-${String(n).padStart(12, "0")}`;
const add = (n, email, confirmed, meta = {}) => o.query("insert into auth.users (id,email,email_confirmed_at,raw_user_meta_data) values ($1,$2,$3,$4::jsonb)", [uid(n), email, confirmed ? new Date() : null, JSON.stringify(meta)]);
const canon = async (e) => (await o.query("select public.canonical_email($1) c", [e])).rows[0].c;

suite.check("case and spaces are ignored", (await canon("  Ali@Example.COM ")) === "ali@example.com");
suite.check("gmail dots and +tag are ignored", (await canon("A.l.i+shop@gmail.com")) === "ali@gmail.com" && (await canon("ali@googlemail.com")) === "ali@gmail.com");
suite.check("dots are kept on other providers", (await canon("a.li@example.com")) === "a.li@example.com");
suite.check("outlook +tag is ignored", (await canon("ali+x@outlook.com")) === "ali@outlook.com");

await add(1, "ali@gmail.com", true, { store_name: "متجر علي" });
let e = await expectError(o, "insert into auth.users (id,email) values ($1,'A.LI+2@gmail.com')", [uid(2)]);
suite.check("an alias of a confirmed address cannot create a second account", e !== null, e ?? "");
e = await expectError(o, "insert into auth.users (id,email,raw_user_meta_data) values ($1,'ali@gmail.com','{\"account_type\":\"customer\"}')", [uid(3)]);
suite.check("a customer signup cannot reuse a merchant's address", e !== null, e ?? "");
suite.check("prepare_signup_email says taken for confirmed", (await o.query("select public.prepare_signup_email('al.i@gmail.com') r")).rows[0].r === "taken");
e = await expectError(o, "update auth.users set email='ali+z@gmail.com' where id=$1", [uid(1)]);
suite.check("a user can keep an address when updating themselves", e === null, e ?? "");

await add(4, "bob@example.com", false, { store_name: "متجر بوب" });
const r = (await o.query("select public.prepare_signup_email('BOB@example.com') r")).rows[0].r;
const left = Number((await o.query("select count(*) n from auth.users where email ilike 'bob@%'")).rows[0].n);
const sellers = Number((await o.query("select count(*) n from public.sellers where id=$1", [uid(4)])).rows[0].n);
suite.check("an unconfirmed attempt is replaced, with its seller row", r === "ok" && left === 0 && sellers === 0);
await add(5, "bob@example.com", false, { account_type: "customer" });
suite.check("the replacement is created cleanly", Number((await o.query("select count(*) n from auth.users where email='bob@example.com'")).rows[0].n) === 1);
e = await expectError(o, "insert into auth.users (id,email) values ($1,'Bob@Example.com')", [uid(6)]);
suite.check("concurrent duplicate is blocked by the trigger", e !== null);

// Concurrency: 8 parallel signups for the same mailbox written as different aliases, only one may win.
const racers = ["r.ace@gmail.com","race@gmail.com","race+1@gmail.com","R.A.C.E@gmail.com","race+2@googlemail.com","ra.ce+x@gmail.com","RACE@GMAIL.COM","race+y@gmail.com"];
const results = await Promise.allSettled(racers.map(async (em, i) => { const c = await connect(db.url); try { await c.query("insert into auth.users (id,email) values ($1,$2)", [uid(100 + i), em]); } finally { await c.end(); } }));
const won = results.filter((x) => x.status === "fulfilled").length;
suite.check("parallel alias signups: exactly one is created", won === 1, `won=${won}`);

// Changing an existing account's email to someone else's mailbox is refused; confirmed rows survive a replace.
await add(20, "carol@example.com", true);
await add(21, "dave@example.com", true);
e = await expectError(o, "update auth.users set email='Carol@Example.com' where id=$1", [uid(21)]);
suite.check("an email change onto another account's mailbox is refused", e !== null);
await add(22, "erin@gmail.com", false);
await o.query("select public.prepare_signup_email('erin@gmail.com')");
suite.check("replace deletes only the unconfirmed row, never confirmed ones", Number((await o.query("select count(*) n from auth.users where id in ($1,$2)", [uid(20), uid(21)])).rows[0].n) === 2 && Number((await o.query("select count(*) n from auth.users where id=$1", [uid(22)])).rows[0].n) === 0);
// Mixed concurrency: signups, email changes and pending-replace calls for the same mailbox at once, repeated.
let mixedOk = true, detail = "";
for (let round = 0; round < 5 && mixedOk; round++) {
  const key = `mix${round}`;
  const base = 300 + round * 20;
  await o.query("insert into auth.users (id,email) values ($1,$2)", [uid(base), `src${round}@example.com`]);
  const ops = [
    ...Array.from({ length: 4 }, (_, k) => async (c) => c.query("insert into auth.users (id,email) values ($1,$2)", [uid(base + 1 + k), k % 2 ? `${key}@gmail.com` : `M.${key}+${k}@gmail.com`])),
    async (c) => c.query("update auth.users set email=$2 where id=$1", [uid(base), `${key}@gmail.com`]),
    async (c) => c.query("select public.prepare_signup_email($1)", [`${key}@gmail.com`]),
    async (c) => c.query("select public.prepare_signup_email($1)", [`${key}+z@gmail.com`]),
  ];
  const res = await Promise.allSettled(ops.map(async (op) => { const c = await connect(db.url); try { return await op(c); } finally { await c.end(); } }));
  const deadlocks = res.filter((x) => x.status === "rejected" && /deadlock/i.test(String(x.reason))).length;
  const n = Number((await o.query("select count(*) n from auth.users where public.canonical_email(email) = $1", [`${key}@gmail.com`])).rows[0].n);
  if (deadlocks > 0 || n > 1) { mixedOk = false; detail = `round ${round}: deadlocks=${deadlocks} rows=${n}`; }
}
suite.check("mixed signup + email change + replace in parallel: never two rows, no deadlock (5 rounds)", mixedOk, detail);
await o.end();
await stopServer();
suite.finish({});
