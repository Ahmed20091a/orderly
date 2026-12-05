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
// What the guard proves, and what it does not:
//   - It runs on the SAME connection that applied the migrations in the test
//     path (scripts/lib/pg-harness.mjs freshDb(): the owner connection
//     applies every migration file, then this guard reads current_user /
//     session_user from that connection). So the DDL-role identity it checks
//     is the test migration executor's identity, not an env-var name or a
//     comment. In CI the same path runs against the postgres:16 service as
//     user postgres (DATABASE_URL in .github/workflows/exchange-checks.yml).
//   - It does NOT prove the production DDL role: the guard never connects to
//     production. Production identity is UNVERIFIED here; the only live
//     evidence is the earlier production check (postgres is the only object
//     owner in public, 0138 applied -- docs/RUNNING-RECORD.md). A production
//     role change still needs its own review (docs/DEFAULT-PRIVILEGES.md).
//
// Pass condition -- BOTH must hold:
//   1. Identity: the DDL role really is postgres (current_user AND
//      session_user, read from the live session). A change of the DDL role
//      is a security change: the guard FAILS until the expected role, the
//      migration for the new role, the guard and the docs are all updated
//      together (docs/DEFAULT-PRIVILEGES.md, role-change procedure).
//   2. No exposed role: no non-postgres role holds wide default privileges
//      in public while it can leak them -- i.e. while it OWNS objects in
//      public OR it CAN CREATE objects there (CREATE on schema public, by
//      direct grant, via PUBLIC, or via role membership -- checked with
//      has_schema_privilege, which resolves all three). A wide default with
//      no objects AND no way to create any is dormant: a note, not a
//      failure. A role that can create or owns objects but holds no wide
//      defaults is a tight creator/owner: a note, not a failure.
//
// A violation is any of:
//   - the DDL role is not postgres (identity);
//   - postgres holds a wide default privilege in public (a 0138 regression);
//   - a non-postgres role holds wide default privileges in public and owns
//     objects there or can create objects there.
//
// Ownership covers pg_class relkinds r (ordinary), p (partitioned),
// f (foreign), v (view), m (materialized view), S (sequence); pg_proc
// functions; and pg_type types b (custom base), c (composite), d (domain),
// e (enum), r (range), m (multirange) -- excluding dependent types that
// would double-count: array types (typelem <> 0) and shell types (not
// typisdefined) are not independent objects. Composite types need care:
// a standalone composite type (CREATE TYPE ... AS (...)) DOES have a
// pg_class row, so typrelid <> 0 alone does not make it dependent. The
// distinction is the linked pg_class relkind: a standalone composite's
// row is relkind 'c', while a table/view/materialized view's row type
// points at a row of relkind 'r'/'v'/'m'/'p'/'f'. Only relkind 'c'
// counts as an independent composite type. Indexes are skipped: they
// share their table's owner.
//
// "Wide" means any default grant to anon, authenticated or PUBLIC, on any
// object type the guard reviews:
//   tables/views:  SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES,
//                  TRIGGER, MAINTAIN
//   sequences:     USAGE, SELECT, UPDATE
//   functions:     EXECUTE
//   types:         USAGE
// Schema defaults (defaclobjtype 'n', i.e. defaults for future SCHEMAS)
// are NOT public-object exposure and are excluded from the evaluation:
// a wide schema default alone never fails the guard. Global defaults
// (defaclnamespace = 0, no IN SCHEMA) for object types that apply to
// public objects -- functions above all -- are still evaluated.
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

  // 1. Who owns the objects in public? pg_class relkinds r/p/f/v/m/S;
  //    functions from pg_proc; standalone types from pg_type. A composite
  //    type counts only when its linked pg_class row is relkind 'c' (a
  //    standalone composite); row types pointing at tables/views (relkind
  //    'r'/'v'/'m'/...) do not. Array types (typelem <> 0) and shell types
  //    (not typisdefined) are excluded as dependent elements. Indexes are
  //    skipped: they share their table's owner.
  const owners = (
    await client.query(`
      select owner, kind, count(*)::int as n from (
        select pg_get_userbyid(c.relowner) as owner,
               case c.relkind when 'r' then 'table' when 'p' then 'partitioned table'
                    when 'f' then 'foreign table' when 'v' then 'view'
                    when 'm' then 'materialized view' when 'S' then 'sequence' end as kind
        from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'f', 'v', 'm', 'S')
        union all
        select pg_get_userbyid(p.proowner), 'function'
        from pg_proc p where p.pronamespace = 'public'::regnamespace
        union all
        select pg_get_userbyid(t.typowner),
               case t.typtype when 'b' then 'base type' when 'c' then 'composite type'
                    when 'd' then 'domain' when 'e' then 'enum type'
                    when 'r' then 'range type' when 'm' then 'multirange type' end
        from pg_type t
        left join pg_class tc on tc.oid = t.typrelid
        where t.typnamespace = 'public'::regnamespace and t.typtype in ('b', 'c', 'd', 'e', 'r', 'm')
          and t.typelem = 0 and t.typisdefined
          and (t.typtype <> 'c' or tc.relkind = 'c')
      ) x group by 1, 2 order by 1, 2`)
  ).rows;
  const ownedBy = new Map();
  for (const row of owners) ownedBy.set(row.owner, (ownedBy.get(row.owner) ?? 0) + row.n);

  // 2. Who CAN create objects in public? has_schema_privilege resolves a
  //    direct grant, a grant to PUBLIC, and grants inherited through role
  //    membership, so one query covers all three paths.
  const creators = (
    await client.query(`
      select r.rolname as role,
             has_schema_privilege(r.oid, 'public'::regnamespace, 'CREATE') as can_create
      from pg_roles r
      where r.rolname <> 'pg_database_owner' -- pseudo-role standing in for the database owner (postgres here, already evaluated directly); its CREATE capability is the owner's capability, so counting it separately would double-count the same capability under another name`)
  ).rows;
  const canCreateByRole = new Map(creators.map((row) => [row.role, row.can_create === true]));

  // 3. Default privileges that apply to public. A row with defaclnamespace 0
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

  // Schema defaults (objtype 'n') are defaults for future SCHEMAS, not
  // exposure of objects in public: they are listed (see the CLI printout)
  // but excluded from the wide evaluation below.
  const wideByRole = new Map();
  for (const row of defaults) {
    if (row.objtype === "n") continue;
    const wide = wideDefaultGrants(row);
    if (wide.length === 0) continue;
    const list = wideByRole.get(row.creator) ?? [];
    list.push(...wide.map((w) => ({ ...w, creator: row.creator })));
    wideByRole.set(row.creator, list);
  }

  const violations = [];
  const warnings = [];
  const exposedRoles = [];

  // Identity (HIGH-02): the DDL role must be postgres -- both the effective
  // role (current_user, which SET ROLE can change) and the login role
  // (session_user). A change fails loudly until the role change is reviewed
  // and the expected role, its migration, this guard and the docs are
  // updated together.
  const ddlRoleIsPostgres = who.current_user === DDL_ROLE && who.session_user === DDL_ROLE;
  if (!ddlRoleIsPostgres) {
    violations.push(
      `DDL role is ${who.current_user} (session_user ${who.session_user}), not ${DDL_ROLE} -- ` +
        `a DDL-role change is a security change and needs review before it is accepted: see docs/DEFAULT-PRIVILEGES.md`,
    );
  }

  // postgres itself must hold no wide defaults: that is what 0138 guarantees.
  const postgresWide = wideByRole.get(DDL_ROLE) ?? [];
  if (postgresWide.length > 0) {
    violations.push(
      `${DDL_ROLE} still holds wide default privileges in public: ` +
        postgresWide.map((w) => `${w.kind} ${w.names.join("/")} to ${w.grantee} (${w.scope})`).join("; "),
    );
  }

  // Any other role is exposed when it holds wide defaults AND it can leak
  // them: it owns objects in public, or it can create objects there.
  for (const [role, wide] of [...wideByRole.entries()].sort()) {
    if (role === DDL_ROLE) continue;
    const owned = ownedBy.get(role) ?? 0;
    const canCreate = canCreateByRole.get(role) ?? false;
    const detail =
      `${role} holds wide default privileges in public: ` +
      wide.map((w) => `${w.kind} ${w.names.join("/")} to ${w.grantee} (${w.scope})`).join("; ");
    if (owned > 0 || canCreate) {
      const how = [
        owned > 0 ? `owns ${owned} object(s) in public` : null,
        canCreate ? `can CREATE objects in public` : null,
      ]
        .filter(Boolean)
        .join(" and ");
      violations.push(`${detail}, and ${how} -- its next object (or one it already owns) would leak access to anon/authenticated/PUBLIC`);
      exposedRoles.push({ role, owned, canCreate, wide });
    } else {
      warnings.push(`${detail}, but owns 0 objects in public and cannot CREATE there (dormant: no exposure yet)`);
    }
  }
  for (const [role, owned] of [...ownedBy.entries()].sort()) {
    if (role === DDL_ROLE || wideByRole.has(role)) continue;
    const canCreate = canCreateByRole.get(role) ?? false;
    warnings.push(
      `${role} owns ${owned} object(s) in public${canCreate ? " and can CREATE objects there" : ""} but holds no wide default privileges there (tight owner${canCreate ? "/creator" : ""}: no exposure, review why DDL ran as ${role})`,
    );
  }
  // Roles that can CREATE but own nothing and hold no wide defaults: a
  // standing capability worth a note, not a failure.
  for (const [role, canCreate] of [...canCreateByRole.entries()].sort()) {
    if (!canCreate || role === DDL_ROLE || wideByRole.has(role) || ownedBy.has(role)) continue;
    warnings.push(`${role} can CREATE objects in public but holds no wide default privileges there (tight creator: no exposure, review why it can create)`);
  }

  return {
    passed: violations.length === 0,
    currentUser: who.current_user,
    sessionUser: who.session_user,
    ddlRoleIsPostgres,
    owners,
    defaults,
    wideByRole: Object.fromEntries(wideByRole),
    canCreateByRole: Object.fromEntries(canCreateByRole),
    exposedRoles,
    violations,
    warnings,
  };
}

// CLI: fresh test database, same as every other *-check.mjs suite.
// The CLI runs ONLY when this file is executed directly. The negative
// control imports checkDdlRoleGuard() from here, and importing must not
// re-run the whole guard (and its stopServer()) as a side effect.
//
// Identity linkage (the connection IS the migration executor): in
// scripts/lib/pg-harness.mjs, freshDb() creates ONE owner client, applies
// AUTH_STUBS and every migration file with that client's own queries
// ("for (const file of migrations) await owner.query(migrationSql(file))"),
// and returns that same client as db.owner. This CLI guards db.owner --
// the identical connection object -- so current_user/session_user here are
// the migration executor's identity, and the schema_migrations check below
// proves the same connection sees the applied migration history.
async function main() {
  const suite = createSuite("ddl-role-guard");
  await startServer();
  const db = await freshDb();
  const result = await checkDdlRoleGuard(db.owner);

  console.log(`DDL role (live current_user): ${result.currentUser} (session_user: ${result.sessionUser})`);
  for (const row of result.owners) console.log(`  owner ${row.owner}: ${row.n} ${row.kind}(s) in public`);
  for (const row of result.defaults) console.log(`  default ACL ${row.creator} ${row.objtype} [${row.scope}]: ${row.acl}`);
  for (const warning of result.warnings) console.log(`  note: ${warning}`);

  console.log(`  can CREATE in public: ${Object.entries(result.canCreateByRole).filter(([, v]) => v).map(([r]) => r).join(", ") || "(none)"}`);
  const appliedMigrations = (await db.owner.query(`select count(*)::int n from public.schema_migrations`)).rows[0].n;
  suite.check(
    "migration executor is postgres (identity read from the same connection that applied the migrations)",
    result.ddlRoleIsPostgres,
    `current_user=${result.currentUser}; session_user=${result.sessionUser}`,
  );
  suite.check(
    "the guarded connection is the migration executor's: it sees the applied migration history",
    appliedMigrations > 0,
    `schema_migrations rows=${appliedMigrations}`,
  );
  suite.check(
    "postgres default privileges in public still give anon/authenticated/PUBLIC nothing",
    !(result.wideByRole[DDL_ROLE]?.length > 0),
    JSON.stringify(result.wideByRole[DDL_ROLE] ?? []),
  );
  suite.check(
    "no role with wide default privileges owns objects in public or can CREATE objects there",
    result.exposedRoles.length === 0,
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
