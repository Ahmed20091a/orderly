// DDL-role guard (Problem Register shopify / 13).
//
// Migration 0138 only tightens default privileges FOR ROLE postgres. If the
// role that runs DDL ever changes, that role's new objects fall back to the
// wide defaults and nothing fails loudly: 0138 stays green and its own test
// (scripts/default-privileges-check.mjs) still passes, because neither of
// them checks who the DDL role is.
//
// This guard checks the assumption against the live PostgreSQL catalogs, on
// the test database the pg-harness builds (embedded PostgreSQL locally, the
// postgres:16 service in CI). It never touches production and never writes
// to the database it inspects: every query below is a SELECT.
//
// Pass condition (either branch is enough):
//   1. the DDL role really is postgres (current_user, read from the live
//      session, plus the ownership map below), and postgres itself holds no
//      wide default privileges in public; OR
//   2. if the DDL role is not postgres, no other role is actually exposed:
//      a role is exposed only when it BOTH owns objects in public AND holds
//      wide default privileges there. Either half on its own is not a
//      violation: a dormant wide default (no objects) and a tight owner (no
//      wide defaults) are reported as notes, never as failures.
//
// A violation is any of:
//   - postgres holds a wide default privilege in public (a 0138 regression);
//   - a non-postgres role owns >= 1 object in public and holds wide default
//     privileges in public (its next object would leak access).
//
// "Wide" means any default grant to anon, authenticated or PUBLIC, on any
// object type the guard reviews:
//   tables/views:  SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES,
//                  TRIGGER, MAINTAIN
//   sequences:     USAGE, SELECT, UPDATE
//   functions:     EXECUTE
//   types:         USAGE
// PUBLIC is the PostgreSQL pseudo-role: in an ACL it appears as an empty
// grantee ("=r/postgres"), never as a literal role name. Default privileges
// are pg_default_acl only; current grants on existing objects (relacl) and
// explicit grants the app makes on purpose are out of scope here -- this
// guard is about the DDL-role assumption, not a rewrite of the grants model.
//
// Usage: npm run test:ddl-role-guard   (also runs the negative control)
//        node scripts/ddl-role-guard.mjs
// The negative control lives in scripts/ddl-role-guard-negative-control.mjs
// and imports checkDdlRoleGuard() from this file, so both scripts always
// test the same detector against the same live database.
import { pathToFileURL } from "node:url";
import { startServer, stopServer, freshDb, createSuite } from "./lib/pg-harness.mjs";

export const DDL_ROLE = "postgres";
export const WATCHED_RECIPIENTS = ["anon", "authenticated", "PUBLIC"];

// Privilege letters as they appear in an ACL, per default-ACL object type.
const PRIVILEGE_NAMES = {
  r: { r: "SELECT", a: "INSERT", w: "UPDATE", d: "DELETE", D: "TRUNCATE", x: "REFERENCES", t: "TRIGGER", m: "MAINTAIN" },
  S: { r: "SELECT", U: "USAGE", w: "UPDATE" },
  f: { X: "EXECUTE" },
  T: { U: "USAGE" },
  n: { U: "USAGE", C: "CREATE" },
};
const OBJECT_KIND = { r: "table/view", S: "sequence", f: "function", T: "type", n: "schema" };

// Parse one pg_default_acl acl text, e.g. "{anon=r/postgres,authenticated=arwd/postgres,=X/postgres}".
// Returns [{ grantee, privileges: "r", grantor }] with grantee "" meaning PUBLIC.
export function parseDefaultAcl(aclText) {
  if (!aclText) return [];
  const body = aclText.trim().replace(/^\{/, "").replace(/\}$/, "");
  if (!body) return [];
  return body.split(",").map((item) => {
    const eq = item.indexOf("=");
    const slash = item.indexOf("/", eq + 1);
    const rawGrantee = item.slice(0, eq).replace(/^"|"$/g, "");
    return {
      grantee: rawGrantee,
      privileges: item.slice(eq + 1, slash === -1 ? undefined : slash).replace(/\*/g, ""),
      grantor: slash === -1 ? "" : item.slice(slash + 1),
      raw: item,
    };
  });
}

function isWatched(grantee) {
  return grantee === "" || grantee === "PUBLIC" || grantee === "anon" || grantee === "authenticated";
}

function privilegeName(objtype, letter) {
  return PRIVILEGE_NAMES[objtype]?.[letter] ?? letter;
}

// Wide grants inside one pg_default_acl row: [{ grantee, display, privileges, names }].
export function wideDefaultGrants(row) {
  const out = [];
  for (const entry of parseDefaultAcl(row.acl)) {
    if (!isWatched(entry.grantee) || !entry.privileges) continue;
    out.push({
      grantee: entry.grantee === "" ? "PUBLIC" : entry.grantee,
      privileges: entry.privileges,
      names: [...entry.privileges].map((letter) => privilegeName(row.objtype, letter)),
      scope: row.scope,
      objtype: row.objtype,
      kind: OBJECT_KIND[row.objtype] ?? row.objtype,
    });
  }
  return out;
}

// Run the guard against a live client (the harness owner connection). Returns
// a plain result object; it throws on a real database error, never reports
// an error as a pass.
export async function checkDdlRoleGuard(client) {
  const who = (await client.query("select current_user as current_user, session_user as session_user")).rows[0];

  // 1. Who owns the objects in public? Tables, views, materialized views and
  //    sequences come from pg_class; functions from pg_proc; composite/enum
  //    types from pg_type. Indexes are skipped: they share their table's owner.
  const owners = (
    await client.query(`
      select owner, kind, count(*)::int as n from (
        select pg_get_userbyid(c.relowner) as owner,
               case c.relkind when 'r' then 'table' when 'v' then 'view'
                    when 'm' then 'materialized view' when 'S' then 'sequence' end as kind
        from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'S')
        union all
        select pg_get_userbyid(p.proowner), 'function'
        from pg_proc p where p.pronamespace = 'public'::regnamespace
        union all
        select pg_get_userbyid(t.typowner), 'type'
        from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype in ('c', 'e')
      ) x group by 1, 2 order by 1, 2`)
  ).rows;
  const ownedBy = new Map();
  for (const row of owners) ownedBy.set(row.owner, (ownedBy.get(row.owner) ?? 0) + row.n);

  // 2. Default privileges that apply to public. A row with defaclnamespace 0
  //    is global (no IN SCHEMA): it covers functions in every schema,
  //    including public -- 0138's PUBLIC function revoke lives there.
  const defaults = (
    await client.query(`
      select pg_get_userbyid(d.defaclrole) as creator,
             d.defaclobjtype as objtype,
             coalesce(d.defaclacl::text, '{}') as acl,
             case when d.defaclnamespace = 0 then 'global (all schemas)' else n.nspname end as scope
      from pg_default_acl d
      left join pg_namespace n on n.oid = d.defaclnamespace
      where d.defaclnamespace = 0 or n.nspname = 'public'
      order by 1, 2, 4`)
  ).rows;

  const wideByRole = new Map();
  for (const row of defaults) {
    const wide = wideDefaultGrants(row);
    if (wide.length === 0) continue;
    const list = wideByRole.get(row.creator) ?? [];
    list.push(...wide.map((w) => ({ ...w, creator: row.creator })));
    wideByRole.set(row.creator, list);
  }

  const violations = [];
  const warnings = [];

  // postgres itself must hold no wide defaults: that is what 0138 guarantees.
  const postgresWide = wideByRole.get(DDL_ROLE) ?? [];
  if (postgresWide.length > 0) {
    violations.push(
      `${DDL_ROLE} still holds wide default privileges in public: ` +
        postgresWide.map((w) => `${w.kind} ${w.names.join("/")} to ${w.grantee} (${w.scope})`).join("; "),
    );
  }

  // Any other role is exposed only when it both owns objects in public and
  // holds wide defaults there. One half alone is a note, not a failure.
  for (const [role, wide] of [...wideByRole.entries()].sort()) {
    if (role === DDL_ROLE) continue;
    const owned = ownedBy.get(role) ?? 0;
    const detail =
      `${role} holds wide default privileges in public: ` +
      wide.map((w) => `${w.kind} ${w.names.join("/")} to ${w.grantee} (${w.scope})`).join("; ");
    if (owned > 0) {
      violations.push(`${detail}, and owns ${owned} object(s) in public -- its next object would leak access to anon/authenticated/PUBLIC`);
    } else {
      warnings.push(`${detail}, but owns 0 objects in public (dormant: no exposure yet)`);
    }
  }
  for (const [role, owned] of [...ownedBy.entries()].sort()) {
    if (role === DDL_ROLE || wideByRole.has(role)) continue;
    warnings.push(`${role} owns ${owned} object(s) in public but holds no wide default privileges there (tight owner: no exposure, review why DDL ran as ${role})`);
  }
  if (who.current_user !== DDL_ROLE) {
    warnings.push(
      `DDL role is ${who.current_user}, not ${DDL_ROLE} (current_user read from the live session, not from an env var or a comment) -- ` +
        `no exposed role was found, so this alone does not fail the guard, but a role change is a security change: see docs/DEFAULT-PRIVILEGES.md`,
    );
  }

  return {
    passed: violations.length === 0,
    currentUser: who.current_user,
    sessionUser: who.session_user,
    ddlRoleIsPostgres: who.current_user === DDL_ROLE,
    owners,
    defaults,
    wideByRole: Object.fromEntries(wideByRole),
    violations,
    warnings,
  };
}

// CLI: fresh test database, same as every other *-check.mjs suite.
// The CLI runs ONLY when this file is executed directly. The negative
// control imports checkDdlRoleGuard() from here, and importing must not
// re-run the whole guard (and its stopServer()) as a side effect.
async function main() {
  const suite = createSuite("ddl-role-guard");
  await startServer();
  const db = await freshDb();
  const result = await checkDdlRoleGuard(db.owner);

  console.log(`DDL role (live current_user): ${result.currentUser} (session_user: ${result.sessionUser})`);
  for (const row of result.owners) console.log(`  owner ${row.owner}: ${row.n} ${row.kind}(s) in public`);
  for (const row of result.defaults) console.log(`  default ACL ${row.creator} ${row.objtype} [${row.scope}]: ${row.acl}`);
  for (const warning of result.warnings) console.log(`  note: ${warning}`);

  suite.check(
    "DDL role verified from the live session, and either it is postgres or no role is actually exposed (0138 only covers postgres)",
    result.ddlRoleIsPostgres || result.violations.length === 0,
    `current_user=${result.currentUser}; violations=${result.violations.length}`,
  );
  suite.check(
    "postgres default privileges in public still give anon/authenticated/PUBLIC nothing",
    !(result.wideByRole[DDL_ROLE]?.length > 0),
    JSON.stringify(result.wideByRole[DDL_ROLE] ?? []),
  );
  suite.check(
    "no non-postgres role both owns objects in public and holds wide default privileges there",
    result.violations.filter((v) => !v.startsWith(`${DDL_ROLE} still holds`)).length === 0,
    result.violations.join(" | "),
  );
  suite.check(
    "the guard actually inspected a real database (objects and default ACLs were read)",
    result.owners.length > 0 && result.owners.reduce((sum, row) => sum + row.n, 0) > 0,
    `owner rows=${result.owners.length}`,
  );
  suite.finish();
  await stopServer();
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) await main();
