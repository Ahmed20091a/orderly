// A signed-in NON-admin merchant (and an anonymous caller) calls every admin function on the LIVE database. All must be refused.
// Rolled back; nothing is kept. Needs DB_PASSWORD_FILE.
import pg from "pg";
import fs from "node:fs";
const c = new pg.Client({ host: process.env.DB_HOST ?? "aws-0-eu-west-1.pooler.supabase.com", port: 5432, database: "postgres", user: process.env.DB_USER ?? "postgres.wtbsaufjnfgscoczeksm", password: fs.readFileSync(process.env.DB_PASSWORD_FILE, "utf8").trim(), ssl: { rejectUnauthorized: false } });
await c.connect();
await c.query("begin");
const id = (await c.query(`insert into auth.users (id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token,recovery_token,email_change,email_change_token_new) values (gen_random_uuid(),'00000000-0000-0000-0000-000000000000','authenticated','authenticated','orderly-adm-probe@example.test','x',now(),'{"provider":"email","providers":["email"]}','{"store_name":"Probe","owner_name":"Probe"}',now(),now(),'','','','') returning id`)).rows[0].id;
const fns = (await c.query(`select p.proname, pg_get_function_identity_arguments(p.oid) args, p.pronargs from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'admin\\_%' and p.proname <> 'admin_session_id' order by 1`)).rows;
let failed = 0, n = 0;
const attempt = async (who, f) => {
  const sp = "s" + n++;
  await c.query("savepoint " + sp);
  // pass null/default arguments: the caller check must refuse before any argument matters
  const args = f.args ? f.args.split(", ").map(() => "null").join(",") : "";
  let verdict;
  try {
    const r = await c.query(`select public.${f.proname}(${args})`);
    const v = JSON.stringify(r.rows[0]).slice(0, 80);
    // two functions only report status; for a non-admin they must answer "not admin" / false
    const statusOnly = f.proname === "admin_access" || f.proname === "admin_email_verified";
    if (statusOnly && /(admin":false|admin_email_verified":false)/.test(v)) verdict = "answers not-admin " + v;
    else { failed++; verdict = "ALLOWED " + v; }
  } catch (e) {
    // strict: only a real denial counts (42501 permission denied, or the function's own forbidden / not_authenticated).
    // Any other error (bad arguments, a crash) is not proof of a refusal and fails the check.
    const denied = e.code === "42501" || (e.code === "P0001" && /^(forbidden|not_authenticated)$/.test(e.message));
    if (denied) verdict = `refused (${e.code}): ` + e.message.slice(0, 40);
    else { failed++; verdict = `ALLOWED-OR-BROKEN unexpected error ${e.code}: ` + e.message.slice(0, 50); }
  }
  console.log(`${/ALLOWED|RETURNED ADMIN/.test(verdict) ? "FAIL" : "PASS"}  ${who.padEnd(14)} ${f.proname.padEnd(26)} ${verdict}`);
  await c.query("rollback to savepoint " + sp);
};
await c.query("set local role authenticated");
await c.query("select set_config('request.jwt.claims',$1,true), set_config('request.jwt.claim.sub',$2,true)", [JSON.stringify({ sub: id, role: "authenticated", aal: "aal1" }), id]);
for (const f of fns) await attempt("merchant", f);
await c.query("reset role"); await c.query("set local role anon");
await c.query("select set_config('request.jwt.claims','{\"role\":\"anon\"}',true), set_config('request.jwt.claim.sub','',true)");
for (const f of fns) await attempt("anonymous", f);
await c.query("reset role"); await c.query("rollback");
console.log(failed ? `\n${failed} FAILED` : "\nevery admin function refused a non-admin merchant and an anonymous caller (rolled back)");
await c.end();
process.exit(failed ? 1 : 0);
