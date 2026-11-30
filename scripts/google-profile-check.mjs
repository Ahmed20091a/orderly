/** Google sign-in database rules on real PostgreSQL. */
import { startServer, stopServer, freshDb, connect, actAs, expectError, createSuite } from "./lib/pg-harness.mjs";
const suite = createSuite("google-profile");
await startServer();
const db = await freshDb(); const o = db.owner;
const G1 = "99999999-0000-4000-8000-000000000001", G2 = "99999999-0000-4000-8000-000000000002", G3 = "99999999-0000-4000-8000-000000000003", E1 = "99999999-0000-4000-8000-000000000004";
const count = async (t, id) => Number((await o.query(`select count(*) n from public.${t} where id=$1`, [id])).rows[0].n);
await o.query(`insert into auth.users (id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ($1,'g1@x.test',now(),'{"provider":"google"}','{"full_name":"Sara","account_type":"customer","store_name":"hacked"}'),
 ($2,'g2@x.test',now(),'{"provider":"google"}','{}'),
 ($3,'g3@x.test',now(),'{"provider":"google"}','{}'),
 ($4,'e1@x.test',now(),'{"provider":"email"}','{"store_name":"متجر عادي"}')`, [G1, G2, G3, E1]);
await o.query(`insert into auth.identities (user_id, provider, identity_data) values
 ($1,'google','{"email_verified":true}'), ($2,'google','{"email_verified":false}'), ($3,'google','{}')`, [G1, G2, G3]);
suite.check("a Google user gets no seller row, whatever the metadata says", (await count("sellers", G1)) === 0);
suite.check("a Google user gets no customer row either", (await count("customers", G1)) === 0);
suite.check("an email user still gets the seller row as before", (await count("sellers", E1)) === 1);
const c = await connect(db.url);
const svc = () => actAs(c, { role: "service_role" });
const q = async (sql, p = []) => (await c.query(sql, p)).rows[0];
await svc();
suite.check("state is none for a Google user without a profile", (await q("select public.google_account_state($1) r", [G1])).r === "none");
suite.check("state is seller for an email merchant", (await q("select public.google_account_state($1) r", [E1])).r === "seller");
suite.check("unverified Google email cannot get a profile", (await q("select public.complete_google_profile($1,'seller','متجر','0100') r", [G2])).r === "not_allowed");
suite.check("missing email_verified counts as unverified", (await q("select public.complete_google_profile($1,'customer','سارة','') r", [G3])).r === "not_allowed");
suite.check("unknown type refused", (await q("select public.complete_google_profile($1,'admin','x','') r", [G1])).r === "invalid_type");
suite.check("merchant needs a shop name", (await q("select public.complete_google_profile($1,'seller','','') r", [G1])).r === "invalid_name");
suite.check("verified Google user becomes a customer", (await q("select public.complete_google_profile($1,'customer','سارة','01012345678') r", [G1])).r === "ok" && (await count("customers", G1)) === 1 && (await count("sellers", G1)) === 0);
suite.check("a second completion as merchant is refused: no type mixing", (await q("select public.complete_google_profile($1,'seller','متجر جديد','') r", [G1])).r === "has_profile" && (await count("sellers", G1)) === 0);
suite.check("an email merchant cannot be turned into a customer through this function", (await q("select public.complete_google_profile($1,'customer','x y','') r", [E1])).r === "not_allowed");
for (const who of [{ role: "anon" }, { role: "authenticated", sub: G1 }]) {
  await actAs(c, who);
  for (const s of [`select public.google_account_state('${G1}')`, `select public.complete_google_profile('${G3}','seller','متجر','')`]) {
    const e = await expectError(c, s);
    suite.check(`${who.role} cannot run ${s.slice(7, 40)}`, /permission denied/.test(e ?? ""), e ?? "ALLOWED");
  }
}
await c.end();
suite.finish();
await stopServer();
