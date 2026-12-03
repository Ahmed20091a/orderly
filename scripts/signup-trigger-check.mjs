/** Signup seller trigger tests on real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite } from "./lib/pg-harness.mjs";

const suite = createSuite("signup-trigger");
const info = await startServer();
const db = await freshDb(undefined, { realSignup: true });
const o = db.owner;
const uid = (n) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
const signup = (n, email, meta) => o.query("insert into auth.users (id,email,raw_user_meta_data) values ($1,$2,$3::jsonb)", [uid(n), email, JSON.stringify(meta)]);
const seller = async (n) => (await o.query("select * from public.sellers where id=$1", [uid(n)])).rows[0];

await signup(1, "ok@x.test", { store_name: "  متجر النور  ", owner_name: "أحمد", phone: "+20 100-123 4567" });
let s = await seller(1);
suite.check("normal signup creates exactly one seller with trimmed / cleaned profile fields", s && s.store_name === "متجر النور" && s.owner_name === "أحمد" && s.phone === "+201001234567" && s.whatsapp === s.phone, JSON.stringify(s));
suite.check("new seller is pending review, EGP, contact opt-in off", s.status === "pending" && s.currency === "EGP" && s.show_contact_on_tracking === false);

await signup(2, "evil@x.test", { store_name: "متجر", status: "suspended", role: "service_role", is_admin: true, admin: true, id: uid(99), seller_id: uid(99), currency: "USD", show_contact_on_tracking: true, user_role: "admin" });
s = await seller(2);
const admins = Number((await o.query("select count(*) n from public.admins")).rows[0].n);
suite.check("metadata cannot set status, currency, contact opt-in or id", s.status === "pending" && s.currency === "EGP" && s.show_contact_on_tracking === false && s.id === uid(2));
suite.check("metadata cannot create an admin or a seller for another id", admins === 0 && !(await seller(99)));

e1: {
  const e = await expectError(o, "insert into auth.users (id,email,raw_user_meta_data) values ($1,'OK@x.test','{}')", [uid(3)]);
  const n = Number((await o.query("select count(*) n from public.sellers where email ilike 'ok@x.test'")).rows[0].n);
  suite.check("repeated signup with the same email is refused and creates no second seller", e !== null && n === 1, e ?? "");
}

await signup(4, "weird@x.test", { store_name: 12345, owner_name: ["a"], phone: { x: 1 } });
s = await seller(4);
suite.check("non-string metadata falls back to defaults (no cast errors, no crash)", s && s.store_name === "متجري" && s.owner_name === "" && s.phone === "", JSON.stringify(s));
await signup(5, "long@x.test", { store_name: "ا".repeat(500), owner_name: "ب".repeat(500), phone: "9".repeat(500) });
s = await seller(5);
suite.check("long values are truncated to column limits", s.store_name.length === 80 && s.owner_name.length === 80 && s.phone.length === 20);
await signup(6, "ctl@x.test", { store_name: "متجر\u0007\u0000x".replace("\u0000", ""), owner_name: "a\nb" });
s = await seller(6);
suite.check("control characters are stripped", !/[\u0000-\u001f]/.test(s.store_name + s.owner_name), JSON.stringify([s.store_name, s.owner_name]));
await signup(7, "short@x.test", { store_name: "x" });
suite.check("a too-short store name falls back to the default", (await seller(7)).store_name === "متجري");
await o.query("insert into auth.users (id,email,raw_user_meta_data) values ($1,'nometa@x.test',null)", [uid(8)]);
suite.check("null metadata still creates a seller", Boolean(await seller(8)));

// profile creation failure: whole signup must fail, no orphan account
await o.query(`create function public.test_break() returns trigger language plpgsql as $$ begin raise exception 'simulated_profile_failure'; end $$;
               create trigger test_break before insert on public.sellers for each row execute function public.test_break();`);
const failure = await expectError(o, "insert into auth.users (id,email,raw_user_meta_data) values ($1,'fail@x.test','{}')", [uid(9)]);
const orphan = Number((await o.query("select count(*) n from auth.users where id=$1", [uid(9)])).rows[0].n);
suite.check("profile creation failure aborts the signup: no auth user without a seller row", failure !== null && orphan === 0, failure ?? "");
await o.query("drop trigger test_break on public.sellers");

// hardening of the function itself
const fn = (await o.query("select prosecdef, proconfig from pg_proc where proname='handle_new_user' and pronamespace='public'::regnamespace")).rows[0];
suite.check("handle_new_user is SECURITY DEFINER with an empty search_path", fn.prosecdef && (fn.proconfig ?? []).some((x) => /^search_path=("")?$/.test(x)), JSON.stringify(fn.proconfig));
const loose = (await o.query(`select proname from pg_proc where pronamespace='public'::regnamespace and prosecdef and not exists (select 1 from unnest(coalesce(proconfig,'{}')) x where x like 'search_path=%')`)).rows;
suite.check("every SECURITY DEFINER function in public has a fixed search_path", loose.length === 0, loose.map((r) => r.proname).join());
const c = await connect(db.url);
for (const role of ["anon", "authenticated", "service_role"]) {
  await actAs(c, { role, sub: uid(1) });
  const e = await expectError(c, "select public.handle_new_user()");
  suite.check(`${role} cannot execute handle_new_user directly`, /permission denied/.test(e ?? ""), e ?? "allowed");
}
await actAs(c, { role: "authenticated", sub: uid(1) });
const e2 = await expectError(c, "insert into public.sellers (id,email,store_name,status) values ($1,'z@z.test','ab','active')", [uid(50)]);
suite.check("a client cannot insert a seller row for another id", e2 !== null, e2 ?? "");
await c.end();
await o.end();
await stopServer();
suite.finish({ database: info.version });
