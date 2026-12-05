// Read-only guard for the assumption behind 0138: production DDL runs as role postgres.
// 0138 only tightens default privileges FOR ROLE postgres, so if the role that creates
// objects ever changes, new objects fall back to the wide defaults (anon/authenticated get
// automatic grants) and nothing fails loudly. This script fails when that happens.
// Needs DB_PASSWORD_FILE (path to a file holding the database password). It never writes.
import pg from "pg";
import fs from "node:fs";

const file = process.env.DB_PASSWORD_FILE;
if (!file) { console.error("set DB_PASSWORD_FILE"); process.exit(2); }

const c = new pg.Client({
  host: process.env.DB_HOST ?? "aws-0-eu-west-1.pooler.supabase.com",
  port: 5432,
  database: "postgres",
  user: process.env.DB_USER ?? "postgres.wtbsaufjnfgscoczeksm",
  password: fs.readFileSync(file, "utf8").trim(),
  ssl: { rejectUnauthorized: false },
});
await c.connect();

const DDL_ROLE = "postgres";
const REVIEW = `migration role changed: review default privileges from scratch for the new role (0138 covers FOR ROLE ${DDL_ROLE} only)`;
// aclitem text: "anon=r/postgres", "authenticated=arwd/postgres", PUBLIC as "=r/postgres"
const wideGrants = (acl) => /(^|[,{])(anon|authenticated)=|(^|[,{])=/.test(acl);

let failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : "  -> " + detail}`); };
const rows = async (s) => (await c.query(s)).rows;

console.log("migration-role guard (read-only) at", new Date().toISOString());

// 1. who owns the objects in public (the role that ran DDL)
const owners = await rows(`
  select owner, count(*)::int n from (
    select pg_get_userbyid(c.relowner) owner from pg_class c where c.relnamespace = 'public'::regnamespace
    union all
    select pg_get_userbyid(p.proowner) from pg_proc p where p.pronamespace = 'public'::regnamespace
    union all
    select pg_get_userbyid(t.typowner) from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype in ('c','e')
  ) x group by 1 order by 1`);
for (const r of owners) console.log(`  owner ${r.owner}: ${r.n} object(s)`);
const foreign = owners.filter((r) => r.owner !== DDL_ROLE);
check(`every object in public is owned by ${DDL_ROLE}`, foreign.length === 0, `${REVIEW}; foreign owners: ${foreign.map((r) => `${r.owner}=${r.n}`).join(", ")}`);

// 2/3. default privileges in public, per creating role
const defaults = await rows(`
  select pg_get_userbyid(d.defaclrole) creator, d.defaclobjtype t, d.defaclacl::text acl
  from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace
  where n.nspname = 'public' order by 1, 2`);
for (const d of defaults) console.log(`  default ACL ${d.creator} ${d.t}: ${d.acl}`);
// A wide default is only exposure when that role actually creates objects in public, so the
// check is the combination: wide defaults for a non-postgres role that also owns objects there.
const otherWide = defaults.filter((d) => d.creator !== DDL_ROLE && wideGrants(d.acl));
const ownedBy = new Map(owners.map((r) => [r.owner, r.n]));
const exposed = [...new Set(otherWide.map((d) => d.creator))].filter((role) => (ownedBy.get(role) ?? 0) > 0);
for (const role of new Set(otherWide.map((d) => d.creator))) {
  console.log(`  note: ${role} has wide defaults in public but owns ${ownedBy.get(role) ?? 0} object(s) there (dormant)`);
}
check(`no non-${DDL_ROLE} role both holds wide default privileges in public and owns objects there`, exposed.length === 0, `${REVIEW}; exposed roles: ${exposed.join(", ")}`);
const pgWide = defaults.filter((d) => d.creator === DDL_ROLE && wideGrants(d.acl));
check(`${DDL_ROLE} default privileges in public still give anon/authenticated/PUBLIC nothing`, pgWide.length === 0, JSON.stringify(pgWide));

console.log(failed === 0 ? "\nOK: the migration-role assumption holds" : `\n${failed} check(s) failed`);
await c.end();
process.exit(failed === 0 ? 0 : 1);
