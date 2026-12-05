// Negative control for the DDL-role guard (Problem Register shopify / 13).
//
// Proves, against a real PostgreSQL database, that scripts/ddl-role-guard.mjs
// actually detects the unsafe state -- not by reading SQL text or a regex,
// but by planting the state and running the same checkDdlRoleGuard() the
// guard script itself runs.
//
// The database is the pg-harness test database only (embedded PostgreSQL
// locally, the postgres:16 service in CI). The harness refuses non-loopback
// DATABASE_URL values, so this can never run against production. Nothing
// here touches a migration file or production data.
//
// Fixed test names (so a failed run is reproducible and cleanup is exact):
//   orderly_ddl_probe            -- the dangerous role: owns objects + wide defaults
//   orderly_ddl_dormant          -- wide defaults, no CREATE, no objects (dormant)
//   orderly_ddl_tight            -- owns an object, tight defaults
//   orderly_ddl_create_capable   -- wide defaults + CREATE on public, no objects
//   orderly_ddl_schema_wide      -- wide GLOBAL schema defaults only (no FP case)
//   orderly_ddl_creator_group    -- holds CREATE on public, no wide defaults
//   orderly_ddl_member           -- member of the creator group + wide defaults
// All seven are NOLOGIN roles (they cannot sign in anywhere).
//
// Sequence, on one fresh test database (PASS cases first, then FAIL cases,
// so each PASS assertion runs while no failing role is planted yet):
//   1. baseline: the guard passes on the untouched database.
//   2. dormant wide defaults alone: the guard still passes -- a wide default
//      with no objects AND no way to create any is only a note. The case is
//      only meaningful because the role is verified to lack CREATE.
//   3. a tight owner alone: the guard still passes (an object owned by
//      another role is only a note while its defaults are tight).
//   4. wide GLOBAL schema defaults alone: the guard still passes -- schema
//      defaults (objtype 'n') are defaults for future schemas, not exposure
//      of objects in public. The guard must see the 'n' row and still pass.
//   5. a non-postgres DDL role, tight: the guard runs with current_user set
//      to the tight role (SET ROLE) -- it must FAIL on identity, naming the
//      role and saying a role change needs review. A DDL-role change is a
//      security change even when the role itself is tight.
//   6. create-capable with wide defaults, no objects: the guard must FAIL,
//      naming the role and CREATE. No object is created with this role --
//      the point is the state BEFORE the first object exists.
//   7. membership-inherited CREATE: the member role holds wide defaults and
//      inherits CREATE on public through its group, owning nothing -- the
//      guard must FAIL, proving has_schema_privilege resolves membership.
//      The group itself (CREATE, no wide defaults) is only a note.
//   8. planted danger: the probe role gets wide defaults for anon /
//      authenticated / PUBLIC, then creates a table, a function, a VIEW, a
//      partitioned table, a materialized view, a standalone composite type,
//      a domain, an enum, a range, a multirange, a foreign table and a
//      table using a probe-owned base type as that role (SET ROLE, so the
//      objects are really owned by the probe role). Behavioural proof: the
//      new table really is readable by anon, the new function really is
//      executable by PUBLIC, the new view really is readable by anon, and
//      the new sequence really grants USAGE/SELECT to authenticated -- the
//      leak is real, not just a catalog row. The guard must FAIL, naming
//      the probe role, and its owners map must list every probe-owned
//      object kind (13 kinds). Range/multirange ownership is verified per
//      type, not assumed: on PostgreSQL 19 ALTER OWNER on the range
//      transfers the multirange, on PostgreSQL 16 it does not, so the
//      fixture checks the multirange owner and transfers it explicitly
//      when it is still postgres. The base type is hstore (a real contrib
//      base type): a base type cannot be created in pure SQL, because its
//      I/O functions cannot return a shell type in SQL or PL/pgSQL -- so
//      it is created as postgres and its ownership is transferred to the
//      probe role, exactly like the range.
//   9. cleanup (finally, even if a check above fails): drop the planted
//      objects, the foreign server, revoke the planted defaults, drop all
//      seven roles, then run the guard once more -- it must pass again,
//      proving the database is clean and the guard clears. No test role,
//      no test object, no test type, no default-ACL row for a test role,
//      no test foreign server and no test extension may be left.
//      FIX-04: roles are created gradually during the test, so cleanup
//      checks each role's existence in pg_roles first and silently skips
//      a role that was never created -- a failure after the first two
//      roles must not report spurious errors for the other five. A role
//      that exists is still revoked, DROP OWNED BY'd and dropped, and
//      real cleanup errors are still recorded, never hidden.
//      FIX-05: the hstore extension is dropped only when this test created
//      it. Before creating it, the test checks pg_extension: if hstore
//      already exists, the test refuses the contaminated fixture with a
//      clear message instead of using it indiscriminately -- and cleanup
//      then leaves it alone.
//
// Test-only failure injection (cleanup robustness; unset in normal runs,
// including CI). These env vars only inject failures to exercise cleanup;
// they never weaken a check:
//   DDL_GUARD_FAIL_AT=roles2   -- throw after the first two roles exist
//   DDL_GUARD_FAIL_AT=midplant -- throw mid-planting in step 8
//   DDL_GUARD_PREEXISTING_EXTENSION=1 -- install hstore before step 8,
//     so the pre-existence check must refuse it and cleanup must not
//     delete it.
//   DDL_GUARD_UNEXPECTED_ERROR=1 -- throw an untagged (unexpected) error
//     mid-test, after step 7. The run must record "run: no unexpected
//     error" as FAIL, still clean up, still finish and stop, and exit
//     non-zero -- proving the unexpected-error path never passes as success.
//
// FIX-13: the DDL_GUARD_PREEXISTING_EXTENSION setup block is the FIRST
// step inside the inner try (the one with the cleanup finally), not
// after initialization -- so a failure creating the extension still
// runs the full inner cleanup instead of skipping it.
//
// Run-cycle contract, continued (FIX-10): the harness lifecycle itself
// is protected. startServer() and freshDb() run inside the outer try
// (not at module top level), with serverStarted recorded after
// startServer() succeeds, so an initialization failure is recorded as a
// failing check instead of dying silently with a possibly running server.
// suite.finish() and stopServer() run in an independent guaranteed path:
// stopServer() sits in finish()'s finally, so the server always shuts
// down even if finish() throws. A failure in cleanup, in the guard after
// cleanup, or in harness shutdown is itself a FAIL. The exit code follows
// the checks (failedChecks > 0 means exit 1), not just finish().
//
// Run-cycle contract (FIX-06): an injected failure is an EXPECTED outcome,
// not a crash. It is thrown tagged with its kind, caught explicitly, and
// reported as a passing injection verdict -- but ONLY when the exception
// is exactly the expected one AND every cleanup assertion passed.
// Anything unexpected is recorded as a failing check, never swallowed and
// never rethrown past cleanup: suite.finish() and stopServer() always run,
// and the exit code is 0 exactly when no check failed. A cleanup failure
// or a guard failure after cleanup is therefore still a FAIL.
//
// This script itself exits 0 only when the guard rejected every unsafe state
// above and passed everywhere else. A real database error is never
// swallowed as a pass: it propagates and fails the run.
import { startServer, stopServer, freshDb, createSuite } from "./lib/pg-harness.mjs";
import { checkDdlRoleGuard } from "./ddl-role-guard.mjs";

const PROBE_ROLE = "orderly_ddl_probe";
const DORMANT_ROLE = "orderly_ddl_dormant";
const TIGHT_ROLE = "orderly_ddl_tight";
const CREATE_ROLE = "orderly_ddl_create_capable";
const SCHEMA_ROLE = "orderly_ddl_schema_wide";
const GROUP_ROLE = "orderly_ddl_creator_group";
const MEMBER_ROLE = "orderly_ddl_member";
const ALL_ROLES = [PROBE_ROLE, DORMANT_ROLE, TIGHT_ROLE, CREATE_ROLE, SCHEMA_ROLE, MEMBER_ROLE, GROUP_ROLE];
const PROBE_TABLE = "ddl_probe_table";
const PROBE_SEQ = "ddl_probe_table_id_seq";
const PROBE_FN = "ddl_probe_fn";
const PROBE_VIEW = "ddl_probe_view";
const PROBE_PART = "ddl_probe_part";
const PROBE_DOMAIN = "ddl_probe_domain";
const PROBE_ENUM = "ddl_probe_enum";
const PROBE_RANGE = "ddl_probe_range";
const PROBE_MULTIRANGE = "ddl_probe_multirange";
const PROBE_FTABLE = "ddl_probe_ftable";
const PROBE_SERVER = "probe_srv";
const PROBE_COMPOSITE = "ddl_probe_composite";
const PROBE_MVIEW = "ddl_probe_mview";
const PROBE_BASE = "hstore";
const PROBE_BASE_USE = "ddl_probe_hstore_use";
const TIGHT_TABLE = "ddl_tight_table";
const ALL_OBJECTS = [PROBE_TABLE, PROBE_SEQ, PROBE_FN, PROBE_VIEW, PROBE_PART, PROBE_MVIEW, PROBE_DOMAIN, PROBE_ENUM, PROBE_RANGE, PROBE_MULTIRANGE, PROBE_FTABLE, PROBE_BASE_USE, TIGHT_TABLE];
const ALL_TYPES = [PROBE_DOMAIN, PROBE_ENUM, PROBE_RANGE, PROBE_MULTIRANGE, PROBE_COMPOSITE, PROBE_BASE];

const suite = createSuite("ddl-role-guard-negative-control");
// FIX-06: count failed checks locally so the final injection verdict can
// require a clean cleanup (the suite object itself exposes no counter).
let failedChecks = 0;
const check = (title, ok, detail = "") => {
  if (!ok) failedChecks++;
  suite.check(title, ok, detail);
};

// FIX-10: harness lifecycle state. startServer() and freshDb() run inside
// the outer try below, not here: an initialization failure is then
// recorded as a failing check instead of dying silently with no report
// and a possibly running server. serverStarted is recorded after
// startServer() succeeds; stopServer() is safe to call even when it is
// false (it no-ops on empty state), so the shutdown path runs
// unconditionally in the outer finally.
let serverStarted = false;
let db = null;
let o = null;
let planted = false;
// FIX-05 bookkeeping: was the hstore extension created by THIS test run?
// Cleanup drops it only when the answer is yes. A pre-existing extension
// (simulated by DDL_GUARD_PREEXISTING_EXTENSION=1, or found by the step-8
// check in a non-fresh database) must be refused, never deleted.
let extensionCreatedByTest = false;
let extensionPreexisting = false;
let fdwCreatedByTest = false;
let fdwPreexisting = false;
const failAt = process.env.DDL_GUARD_FAIL_AT;
// FIX-06: tag an injected failure with its kind so the catch block can
// recognize it and tell it apart from any other error.
function failInjected(kind, message) {
  const error = new Error(message);
  error.expectedInjection = kind;
  throw error;
}
let expectedFailure = null;

async function dropRoleIfExists(role) {
  await o.query(`drop role if exists ${role}`);
}
async function revokeProbeDefaults(role) {
  // Revoking defaults that were never granted is harmless, so cleanup can
  // run unconditionally. Errors are collected by cleanup() and reported --
  // never silently treated as success.
  await o.query(`alter default privileges for role ${role} in schema public revoke all on tables from anon, authenticated, public`);
  await o.query(`alter default privileges for role ${role} in schema public revoke all on sequences from anon, authenticated, public`);
  await o.query(`alter default privileges for role ${role} in schema public revoke execute on functions from anon, authenticated, public`);
  await o.query(`alter default privileges for role ${role} revoke execute on functions from public`);
  await o.query(`alter default privileges for role ${role} revoke all on schemas from anon, authenticated, public`);
}
async function cleanup() {
  // Always clean up as postgres: if a planting step threw mid-way, the
  // session may still be SET ROLE to a test role, and drops would fail
  // with "must be owner" instead of cleaning up.
  await o.query(`reset role`);
  const errors = [];
  // Objects first: the view, then the foreign table and its server, then
  // the types in dependency order (range before multirange: dropping the
  // range also drops its multirange, while dropping the multirange alone
  // fails because the range requires it), then the table (its sequence
  // goes with it via CASCADE) and the function. Each drop reports its own
  // error so one failure cannot abort the rest.
  for (const [label, sql] of [
    ["view", `drop view if exists public.${PROBE_VIEW}`],
    ["materialized view", `drop materialized view if exists public.${PROBE_MVIEW}`],
    ["foreign table", `drop foreign table if exists public.${PROBE_FTABLE}`],
    ["server", `drop server if exists ${PROBE_SERVER} cascade`],
    // FIX-09: drop postgres_fdw only when this test created it, and only
    // after the foreign server (its dependent) is gone.
    ...(fdwCreatedByTest ? [["fdw extension", `drop extension postgres_fdw cascade`]] : []),
    ["base-type use table", `drop table if exists public.${PROBE_BASE_USE}`],
    // FIX-05: drop the extension only when this test created it. An
    // extension that pre-existed must survive cleanup untouched.
    ...(extensionCreatedByTest ? [["extension", `drop extension ${PROBE_BASE} cascade`]] : []),
    ["range", `drop type if exists public.${PROBE_RANGE}`],
    ["multirange", `drop type if exists public.${PROBE_MULTIRANGE}`],
    ["enum", `drop type if exists public.${PROBE_ENUM}`],
    ["composite", `drop type if exists public.${PROBE_COMPOSITE}`],
    ["domain", `drop domain if exists public.${PROBE_DOMAIN}`],
    ["partitioned table", `drop table if exists public.${PROBE_PART}`],
    ["probe table", `drop table if exists public.${PROBE_TABLE} cascade`],
    ["function", `drop function if exists public.${PROBE_FN}()`],
    ["tight table", `drop table if exists public.${TIGHT_TABLE} cascade`],
  ]) {
    try {
      await o.query(sql);
    } catch (error) {
      errors.push(`${label} drop: ${error.message}`);
    }
  }
  for (const role of ALL_ROLES) {
    // FIX-04: roles are created gradually during the test. If the test
    // fails after only the first two roles exist, cleanup must not report
    // spurious errors for roles that were never created. Check existence
    // in pg_roles first; skip a missing role silently. A role that exists
    // is still revoked, DROP OWNED BY'd and dropped, and real errors are
    // recorded exactly as before -- nothing is hidden.
    // FIX-08: the existence query itself lives inside error handling: if
    // it fails, the failure is recorded (never hidden) and cleanup moves
    // on to the next role instead of stopping.
    let exists;
    try {
      exists = (await o.query(`select 1 from pg_roles where rolname = $1`, [role])).rows.length > 0;
    } catch (error) {
      errors.push(`${role} existence check: ${error.message}`);
      continue;
    }
    if (!exists) continue;
    try {
      await revokeProbeDefaults(role);
    } catch (error) {
      errors.push(`${role} revoke: ${error.message}`);
    }
    try {
      // DROP OWNED BY is the guaranteed cleanup: revoking a function's
      // PUBLIC execute leaves a residual "{role=X/role}" default-ACL row
      // (the owner's own EXECUTE), and DROP ROLE refuses while that row
      // exists. DROP OWNED BY removes default-privilege entries and any
      // object the role still owns.
      await o.query(`drop owned by ${role}`);
      await dropRoleIfExists(role);
    } catch (error) {
      errors.push(`${role} drop: ${error.message}`);
    }
  }
  planted = false;
  return errors;
}

async function ownedObjectCount(role) {
  return (
    await o.query(
      `select count(*)::int n from pg_class c where c.relnamespace = 'public'::regnamespace and pg_get_userbyid(c.relowner) = $1`,
      [role],
    )
  ).rows[0].n;
}
async function canCreate(role) {
  return (await o.query(`select has_schema_privilege($1, 'public', 'CREATE') ok`, [role])).rows[0].ok;
}

// FIX-10: initialization inside the protected scope.
try {
  await startServer();
  serverStarted = true;
  db = await freshDb();
  o = db.owner;

try {
  // FIX-13: the pre-existing-extension setup lives INSIDE the inner try,
  // as its first step -- not after initialization. If creating the
  // extension fails, the inner catch records it AND the inner finally
  // still runs the full cleanup (roles/objects/ACLs). (extensionPreexisting
  // and extensionCreatedByTest are unchanged.)
  if (process.env.DDL_GUARD_PREEXISTING_EXTENSION === "1") {
    await o.query(`create extension if not exists ${PROBE_BASE} with schema public`);
    extensionPreexisting = true;
  }

  // 1. Baseline: untouched database, guard passes.
  const baseline = await checkDdlRoleGuard(o);
  check("baseline: guard passes on the untouched test database", baseline.passed, baseline.violations.join(" | "));
  check("baseline: DDL role is postgres", baseline.currentUser === "postgres" && baseline.sessionUser === "postgres", `current_user=${baseline.currentUser}; session_user=${baseline.sessionUser}`);

  // 2. Benign extra role 1: wide defaults, but owns no objects AND cannot
  //    CREATE any -> still passes. The no-CREATE proof is what makes this
  //    case dormant instead of dangerous.
  await o.query(`create role ${DORMANT_ROLE} nologin`);
  await o.query(`alter default privileges for role ${DORMANT_ROLE} in schema public grant select on tables to anon`);
  check("dormant fixture: the role really cannot CREATE in public", (await canCreate(DORMANT_ROLE)) === false, `CREATE=${await canCreate(DORMANT_ROLE)}`);
  check("dormant fixture: the role really owns no objects", (await ownedObjectCount(DORMANT_ROLE)) === 0, `objects=${await ownedObjectCount(DORMANT_ROLE)}`);
  const dormant = await checkDdlRoleGuard(o);
  check(
    "no false positive: a role with wide defaults that owns no objects and cannot CREATE does not fail the guard",
    dormant.passed && dormant.warnings.some((w) => w.includes(DORMANT_ROLE)),
    dormant.violations.join(" | "),
  );

  // 3. Benign extra role 2: owns an object, but its defaults are tight -> still passes.
  await o.query(`create role ${TIGHT_ROLE} nologin`);
  await o.query(`grant usage, create on schema public to ${TIGHT_ROLE}`);
  await o.query(`set role ${TIGHT_ROLE}`);
  await o.query(`create table public.${TIGHT_TABLE} (id int primary key)`);
  await o.query(`reset role`);
  const tightOwner = (await o.query(`select pg_get_userbyid(c.relowner) owner from pg_class c where c.relname = $1`, [TIGHT_TABLE])).rows[0]?.owner;
  check("tight fixture: the object is really owned by the extra role", tightOwner === TIGHT_ROLE, `owner=${tightOwner}`);
  const tight = await checkDdlRoleGuard(o);
  check(
    "no false positive: a role that owns an object but holds no wide defaults does not fail the guard",
    tight.passed && tight.warnings.some((w) => w.includes(TIGHT_ROLE)),
    tight.violations.join(" | "),
  );
  if (failAt === "roles2") {
    failInjected("roles2", "injected failure (DDL_GUARD_FAIL_AT=roles2): the test failed after creating only the first two roles");
  }

  // 4. Wide GLOBAL schema defaults alone: not public-object exposure.
  //    The guard must SEE the 'n' row (it is in its defaults list) and
  //    still pass -- proving the exclusion is a decision, not blindness.
  await o.query(`create role ${SCHEMA_ROLE} nologin`);
  await o.query(`alter default privileges for role ${SCHEMA_ROLE} grant usage on schemas to anon`);
  await o.query(`alter default privileges for role ${SCHEMA_ROLE} grant create on schemas to authenticated`);
  check("schema-defaults fixture: the role really cannot CREATE in public", (await canCreate(SCHEMA_ROLE)) === false, `CREATE=${await canCreate(SCHEMA_ROLE)}`);
  const schemaWide = await checkDdlRoleGuard(o);
  check(
    "no false positive: wide GLOBAL schema defaults alone do not fail the guard",
    schemaWide.passed && !schemaWide.violations.some((v) => v.includes(SCHEMA_ROLE)),
    schemaWide.violations.join(" | "),
  );
  check(
    "schema-defaults fixture: the guard really saw the schema-default row and excluded it on purpose",
    schemaWide.defaults.some((r) => r.objtype === "n" && r.creator === SCHEMA_ROLE),
    JSON.stringify(schemaWide.defaults.filter((r) => r.objtype === "n")),
  );

  // 5. A non-postgres DDL role, tight: run the guard as that role. It must
  //    FAIL on identity -- a DDL-role change is a security change even when
  //    the role itself is tight. RESET ROLE runs even if the guard throws.
  let asTight;
  await o.query(`set role ${TIGHT_ROLE}`);
  try {
    asTight = await checkDdlRoleGuard(o);
  } finally {
    await o.query(`reset role`);
  }
  check(
    "identity: the guard FAILS when the DDL role itself is not postgres, even a tight one",
    asTight.passed === false && asTight.violations.some((v) => v.includes(TIGHT_ROLE) && v.includes("DDL role is")),
    `current_user=${asTight.currentUser}; violations=${asTight.violations.join(" | ")}`,
  );
  check(
    "identity: session_user still proves the login role was postgres while current_user was the tight role",
    asTight.currentUser === TIGHT_ROLE && asTight.sessionUser === "postgres",
    `current_user=${asTight.currentUser}; session_user=${asTight.sessionUser}`,
  );

  // 6. Create-capable with wide defaults, no objects: the guard must FAIL,
  //    naming the role and CREATE. No object is created with this role --
  //    the point is the state BEFORE the first object exists.
  await o.query(`create role ${CREATE_ROLE} nologin`);
  await o.query(`grant usage, create on schema public to ${CREATE_ROLE}`);
  await o.query(`alter default privileges for role ${CREATE_ROLE} in schema public grant select on tables to anon`);
  check("create-capable fixture: the role really can CREATE in public", (await canCreate(CREATE_ROLE)) === true, `CREATE=${await canCreate(CREATE_ROLE)}`);
  check("create-capable fixture: the role really owns no objects (nothing was created with it)", (await ownedObjectCount(CREATE_ROLE)) === 0, `objects=${await ownedObjectCount(CREATE_ROLE)}`);
  const createCapable = await checkDdlRoleGuard(o);
  check(
    "negative control: a CREATE-capable role with wide defaults FAILS even with 0 objects",
    createCapable.passed === false && createCapable.violations.some((v) => v.includes(CREATE_ROLE) && v.includes("CREATE")),
    createCapable.violations.join(" | "),
  );

  // 7. Membership-inherited CREATE: the member holds wide defaults and
  //    inherits CREATE on public through its group, owning nothing -- the
  //    guard must FAIL, proving the CREATE check resolves membership.
  await o.query(`create role ${GROUP_ROLE} nologin`);
  await o.query(`grant usage, create on schema public to ${GROUP_ROLE}`);
  await o.query(`create role ${MEMBER_ROLE} nologin`);
  await o.query(`grant ${GROUP_ROLE} to ${MEMBER_ROLE}`);
  await o.query(`alter default privileges for role ${MEMBER_ROLE} in schema public grant select on tables to anon`);
  check("membership fixture: the member really can CREATE via its group", (await canCreate(MEMBER_ROLE)) === true, `CREATE=${await canCreate(MEMBER_ROLE)}`);
  check("membership fixture: the member really owns no objects", (await ownedObjectCount(MEMBER_ROLE)) === 0, `objects=${await ownedObjectCount(MEMBER_ROLE)}`);
  const member = await checkDdlRoleGuard(o);
  check(
    "negative control: CREATE inherited through role membership FAILS just like a direct grant",
    member.passed === false && member.violations.some((v) => v.includes(MEMBER_ROLE) && v.includes("CREATE")),
    member.violations.join(" | "),
  );
  check(
    "membership fixture: the group itself (CREATE, no wide defaults) is only a note, not a violation",
    !member.violations.some((v) => v.includes(GROUP_ROLE)) && member.warnings.some((w) => w.includes(GROUP_ROLE)),
    member.violations.join(" | "),
  );
  // FIX-11: unexpected-error scenario. A plain (untagged) error thrown
  // mid-test: the catch must record "run: no unexpected error" as FAIL,
  // cleanup/finish/stop must still run, and the exit code must be
  // non-zero -- proving the unexpected-error path never passes as success.
  if (process.env.DDL_GUARD_UNEXPECTED_ERROR === "1") {
    throw new Error("unexpected error (DDL_GUARD_UNEXPECTED_ERROR=1): simulated unexpected failure mid-test");
  }

  // 8. Planted danger: wide defaults for all three recipients, then objects
  //    really created as that role, including the extra object types.
  await o.query(`create role ${PROBE_ROLE} nologin`);
  await o.query(`grant usage, create on schema public to ${PROBE_ROLE}`);
  await o.query(`alter default privileges for role ${PROBE_ROLE} in schema public grant select, insert on tables to anon`);
  await o.query(`alter default privileges for role ${PROBE_ROLE} in schema public grant usage, select on sequences to authenticated`);
  await o.query(`alter default privileges for role ${PROBE_ROLE} in schema public grant execute on functions to public`);
  // FIX-09: track postgres_fdw ownership like hstore. A pre-existing
  // postgres_fdw is used but never deleted; only one the test created is
  // dropped in cleanup, after the foreign server is gone.
  fdwPreexisting = (await o.query(`select 1 from pg_extension where extname = 'postgres_fdw'`)).rows.length > 0;
  if (!fdwPreexisting) {
    await o.query(`create extension postgres_fdw`);
    fdwCreatedByTest = true;
  }
  await o.query(`create server ${PROBE_SERVER} foreign data wrapper postgres_fdw options (host '127.0.0.1', port '5432', dbname 'postgres')`);
  await o.query(`grant usage on foreign server ${PROBE_SERVER} to ${PROBE_ROLE}`);
  // Range/multirange types are created as postgres, then their ownership is
  // transferred to the probe role: (a) a plain role cannot CREATE TYPE AS
  // RANGE (PostgreSQL refuses with "permission denied for function
  // <range>" -- the range constructor), and (b) multiranges have no
  // standalone CREATE TYPE form -- they are created with their range via
  // MULTIRANGE_TYPE_NAME, and ALTER OWNER on the range transfers the
  // multirange too. Ownership is what the guard checks, and both types end
  // up owned by the probe role.
  await o.query(`create type public.${PROBE_RANGE} as range (subtype = int4, multirange_type_name = ${PROBE_MULTIRANGE})`);
  await o.query(`alter type public.${PROBE_RANGE} owner to ${PROBE_ROLE}`);
  // PG 16 vs PG 19: on PG 19 ALTER OWNER on the range transfers the
  // multirange; on PG 16 it does not. Check the multirange owner and
  // transfer it explicitly when it is still postgres -- never assume.
  const multiOwner = (await o.query(`select pg_get_userbyid(t.typowner) o from pg_type t where t.typname = $1`, [PROBE_MULTIRANGE])).rows[0]?.o;
  if (multiOwner !== PROBE_ROLE) {
    await o.query(`alter type public.${PROBE_MULTIRANGE} owner to ${PROBE_ROLE}`);
  }
  // Base type: hstore is a real contrib base type. A base type cannot be
  // created in pure SQL -- its I/O functions cannot return a shell type in
  // SQL or PL/pgSQL (both refuse), and there is no C code here -- so it is
  // created as postgres and its ownership is transferred to the probe role.
  // FIX-05: never silently use -- or later delete -- an extension the test
  // did not create. If hstore already exists, refuse the contaminated
  // fixture with a clear message instead of using it indiscriminately.
  const hstorePreexists = (await o.query(`select 1 from pg_extension where extname = $1`, [PROBE_BASE])).rows.length > 0;
  // FIX-07: record the natural state BEFORE refusing, so the finally
  // block's "not deleted" assertion runs in the natural case too.
  extensionPreexisting = hstorePreexists;
  if (hstorePreexists) {
    // FIX-06: the refusal is the EXPECTED outcome here, not a failing
    // check -- it is thrown tagged and reported by the injection verdict.
    failInjected("preexisting-extension", `refusing to use pre-existing extension ${PROBE_BASE}: it was not created by this test and cleanup must not delete it`);
  }
  check("fixture: the hstore extension does not pre-exist (this test must be its creator)", true, `pre-existing=false`);
  await o.query(`create extension ${PROBE_BASE} with schema public`);
  extensionCreatedByTest = true;
  await o.query(`alter type public.${PROBE_BASE} owner to ${PROBE_ROLE}`);
  await o.query(`set role ${PROBE_ROLE}`);
  await o.query(`create table public.${PROBE_TABLE} (id serial primary key, v text)`);
  await o.query(`create function public.${PROBE_FN}() returns int language sql stable as $$ select 1 $$`);
  await o.query(`create view public.${PROBE_VIEW} as select id, v from public.${PROBE_TABLE}`);
  if (failAt === "midplant") {
    failInjected("midplant", "injected failure (DDL_GUARD_FAIL_AT=midplant): the test failed mid-planting, after the table, function and view were created");
  }
  await o.query(`create table public.${PROBE_PART} (id int primary key, v text) partition by range (id)`);
  await o.query(`create materialized view public.${PROBE_MVIEW} as select id, v from public.${PROBE_TABLE}`);
  await o.query(`create type public.${PROBE_COMPOSITE} as (id integer, value text)`);
  await o.query(`create domain public.${PROBE_DOMAIN} as text check (value <> '')`);
  await o.query(`create type public.${PROBE_ENUM} as enum ('a', 'b')`);
  await o.query(`create table public.${PROBE_BASE_USE} (v public.${PROBE_BASE})`);
  await o.query(`insert into public.${PROBE_BASE_USE} values ('a=>1')`);
  await o.query(`create foreign table public.${PROBE_FTABLE} (id int, v text) server ${PROBE_SERVER} options (table_name '${PROBE_FTABLE}')`);
  await o.query(`reset role`);
  planted = true;
  const probeOwner = (await o.query(`select pg_get_userbyid(c.relowner) owner from pg_class c where c.relname = $1`, [PROBE_TABLE])).rows[0]?.owner;
  check("planted fixture: the table is really owned by the probe role", probeOwner === PROBE_ROLE, `owner=${probeOwner}`);
  const leakedTable = (await o.query(`select has_table_privilege('anon','public.${PROBE_TABLE}','SELECT') ok`)).rows[0].ok;
  const leakedFn = (await o.query(`select has_function_privilege('public','public.${PROBE_FN}()','EXECUTE') ok`)).rows[0].ok;
  check("planted fixture: the new table is really readable by anon (the leak is real)", leakedTable === true, `anon SELECT=${leakedTable}`);
  check("planted fixture: the new function is really executable by PUBLIC (the leak is real)", leakedFn === true, `PUBLIC EXECUTE=${leakedFn}`);
  const probeViewOwner = (await o.query(`select pg_get_userbyid(c.relowner) owner from pg_class c where c.relname = $1`, [PROBE_VIEW])).rows[0]?.owner;
  check("planted fixture: the view is really owned by the probe role", probeViewOwner === PROBE_ROLE, `owner=${probeViewOwner}`);
  const leakedView = (await o.query(`select has_table_privilege('anon','public.${PROBE_VIEW}','SELECT') ok`)).rows[0].ok;
  check("planted fixture: the new view is really readable by anon (the leak is real)", leakedView === true, `anon SELECT=${leakedView}`);
  const probeSeq = (await o.query(`select has_sequence_privilege('authenticated','public.${PROBE_SEQ}','USAGE') u, has_sequence_privilege('authenticated','public.${PROBE_SEQ}','SELECT') s`)).rows[0];
  check("planted fixture: the new sequence really grants USAGE/SELECT to authenticated (the leak is real)", probeSeq.u === true && probeSeq.s === true, `USAGE=${probeSeq.u}; SELECT=${probeSeq.s}`);
  const typeOwners = (
    await o.query(
      `select t.typname, t.typtype, pg_get_userbyid(t.typowner) as owner
       from pg_type t
       where t.typnamespace = 'public'::regnamespace
         and t.typname in ($1, $2, $3, $4, $5, $6)
       order by t.typname`,
      [PROBE_DOMAIN, PROBE_ENUM, PROBE_RANGE, PROBE_MULTIRANGE, PROBE_COMPOSITE, PROBE_BASE],
    )
  ).rows;
  const typeOwnersText = typeOwners.map((r) => `${r.typname}(${r.typtype})=${r.owner}`).join(", ");
  check(
    "planted fixture: every planted type is really owned by the probe role (verified per type, not assumed)",
    [PROBE_DOMAIN, PROBE_ENUM, PROBE_RANGE, PROBE_MULTIRANGE, PROBE_COMPOSITE, PROBE_BASE].every((name) =>
      typeOwners.some((r) => r.typname === name && r.owner === PROBE_ROLE),
    ),
    typeOwnersText,
  );
  check(
    "planted fixture: the composite type is a standalone composite (pg_class relkind 'c'), not a table row type",
    (await o.query(`select c.relkind from pg_type t join pg_class c on c.oid = t.typrelid where t.typname = $1`, [PROBE_COMPOSITE])).rows[0]?.relkind === "c",
    `relkind=${(await o.query(`select c.relkind from pg_type t join pg_class c on c.oid = t.typrelid where t.typname = $1`, [PROBE_COMPOSITE])).rows[0]?.relkind}`,
  );
  const probeMview = (await o.query(`select c.relkind, pg_get_userbyid(c.relowner) owner from pg_class c where c.relname = $1`, [PROBE_MVIEW])).rows[0];
  check("planted fixture: the materialized view is really owned by the probe role", probeMview?.relkind === "m" && probeMview?.owner === PROBE_ROLE, `relkind=${probeMview?.relkind}; owner=${probeMview?.owner}`);
  const probeBaseUse = (await o.query(`select count(*)::int n from public.${PROBE_BASE_USE}`)).rows[0].n;
  check("planted fixture: the probe role really uses its base type (row inserted)", probeBaseUse === 1, `rows=${probeBaseUse}`);
  const probePartKind = (await o.query(`select c.relkind from pg_class c where c.relname = $1`, [PROBE_PART])).rows[0]?.relkind;
  const probeFtableKind = (await o.query(`select c.relkind from pg_class c where c.relname = $1`, [PROBE_FTABLE])).rows[0]?.relkind;
  check("planted fixture: the partitioned table (p) and foreign table (f) really exist", probePartKind === "p" && probeFtableKind === "f", `part=${probePartKind}; ftable=${probeFtableKind}`);

  const caught = await checkDdlRoleGuard(o);
  check(
    "negative control: the guard FAILS on the planted unsafe state",
    caught.passed === false && caught.violations.some((v) => v.includes(PROBE_ROLE)),
    caught.violations.join(" | "),
  );
  check(
    "negative control: the failure names the exposed role and its ownership",
    caught.violations.some((v) => v.includes(PROBE_ROLE) && v.includes("owns")),
    caught.violations.join(" | "),
  );
  const probeKinds = new Set(caught.owners.filter((r) => r.owner === PROBE_ROLE).map((r) => r.kind));
  check(
    "negative control: the guard's owners map lists every probe-owned object kind",
    ["table", "partitioned table", "foreign table", "view", "materialized view", "sequence", "function", "composite type", "base type", "domain", "enum type", "range type", "multirange type"].every((k) => probeKinds.has(k)),
    `probe kinds=${[...probeKinds].join(", ")}`,
  );
} catch (error) {
  // FIX-06: recognize the expected injected failure by its tag. Anything
  // else is a real failure: record it as a failing check (never swallow
  // it) and do NOT rethrow past cleanup -- suite.finish() and stopServer()
  // must still run below.
  if (error && error.expectedInjection) {
    expectedFailure = { kind: error.expectedInjection, message: error.message };
  } else {
    check("run: no unexpected error", false, error?.message ?? String(error));
  }
} finally {
  // 9. Guaranteed cleanup, then prove the guard clears on the clean database.
  // Cleanup errors are reported as a failing check, never thrown from here:
  // throwing out of finally would skip suite.finish() and stopServer().
  // FIX-06: the verification steps themselves are guarded too, so a
  // throwing check is recorded instead of skipping finish/stop.
  try {
  let cleanupErrors = [];
  try {
    cleanupErrors = await cleanup();
  } catch (error) {
    cleanupErrors = [error.message];
  }
  check("cleanup: revokes, DROP OWNED and role drops reported no errors", cleanupErrors.length === 0, cleanupErrors.join(" | "));
  // FIX-06: prove RESET ROLE worked -- the session must be back to
  // postgres before the guard is re-run.
  const currentUserAfterCleanup = (await o.query(`select current_user c`)).rows[0]?.c;
  check("cleanup: the session is back to postgres (RESET ROLE worked)", currentUserAfterCleanup === "postgres", `current_user=${currentUserAfterCleanup}`);
  const after = await checkDdlRoleGuard(o);
  check("cleanup: the guard passes again after the planted state is removed", after.passed, after.violations.join(" | "));
  const leftovers = (
    await o.query(`select count(*)::int n from pg_roles where rolname = any($1)`, [ALL_ROLES])
  ).rows[0].n;
  check("cleanup: no test role is left behind", leftovers === 0, `roles left=${leftovers}`);
  const leftoverObjects = (
    await o.query(`select count(*)::int n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any($1)`, [ALL_OBJECTS])
  ).rows[0].n;
  check("cleanup: no test object is left behind", leftoverObjects === 0 && planted === false, `objects left=${leftoverObjects}`);
  // FIX-05: when the test did not create the extension, the hstore type
  // belongs to the pre-existing extension, not to the test -- it must not
  // count as a leftover test type (and it must not be dropped either).
  const expectedTypes = extensionCreatedByTest ? ALL_TYPES : ALL_TYPES.filter((t) => t !== PROBE_BASE);
  const leftoverTypes = (
    await o.query(`select count(*)::int n from pg_type t where t.typnamespace = 'public'::regnamespace and t.typname = any($1)`, [expectedTypes])
  ).rows[0].n;
  check("cleanup: no test type is left behind", leftoverTypes === 0, `types left=${leftoverTypes}`);
  const leftoverAcls = (
    await o.query(`select count(*)::int n from pg_default_acl d where pg_get_userbyid(d.defaclrole) = any($1)`, [ALL_ROLES])
  ).rows[0].n;
  check("cleanup: no default-ACL row for a test role is left behind", leftoverAcls === 0, `ACL rows left=${leftoverAcls}`);
  const leftoverServer = (
    await o.query(`select count(*)::int n from pg_foreign_server where srvname = $1`, [PROBE_SERVER])
  ).rows[0].n;
  check("cleanup: no test foreign server is left behind", leftoverServer === 0, `servers left=${leftoverServer}`);
  if (extensionCreatedByTest) {
    const leftoverExtension = (
      await o.query(`select count(*)::int n from pg_extension where extname = $1`, [PROBE_BASE])
    ).rows[0].n;
    check("cleanup: no test extension is left behind", leftoverExtension === 0, `extensions left=${leftoverExtension}`);
  } else if (extensionPreexisting) {
    // FIX-05/FIX-07: an extension the test did not create must still be
    // there after cleanup -- deleting it would destroy state the test
    // never owned. The detail states it pre-existed AND stayed present.
    const stillThere = (
      await o.query(`select count(*)::int n from pg_extension where extname = $1`, [PROBE_BASE])
    ).rows[0].n;
    check("cleanup: the pre-existing hstore extension was not deleted", stillThere === 1, `pre-existing=true; extensions present=${stillThere}`);
  }
  // FIX-09: prove the postgres_fdw outcome -- dropped when the test
  // created it, untouched when it pre-existed.
  if (fdwCreatedByTest) {
    const leftoverFdw = (
      await o.query(`select count(*)::int n from pg_extension where extname = 'postgres_fdw'`)
    ).rows[0].n;
    check("cleanup: no test postgres_fdw extension is left behind", leftoverFdw === 0, `extensions left=${leftoverFdw}`);
  } else if (fdwPreexisting) {
    const fdwStillThere = (
      await o.query(`select count(*)::int n from pg_extension where extname = 'postgres_fdw'`)
    ).rows[0].n;
    check("cleanup: a pre-existing postgres_fdw extension was not deleted", fdwStillThere === 1, `pre-existing=true; extensions present=${fdwStillThere}`);
  }
  } catch (error) {
    check("cleanup: cleanup verification completed without an unexpected error", false, error?.message ?? String(error));
  }
}
// FIX-06: the injection verdict. PASS only when the exception is exactly
// the expected one AND every cleanup assertion passed (failedChecks === 0
// counts every check recorded so far, including the cleanup ones).
if (expectedFailure) {
  const injectionExpected =
    (expectedFailure.kind === "roles2" && failAt === "roles2") ||
    (expectedFailure.kind === "midplant" && failAt === "midplant") ||
    expectedFailure.kind === "preexisting-extension";
  check(
    `injection: the run failed exactly as injected (${expectedFailure.kind}) and every cleanup assertion passed`,
    injectionExpected && failedChecks === 0,
    expectedFailure.message,
  );
}
} catch (error) {
  // FIX-10: an initialization failure (startServer/freshDb) or anything
  // else that escaped the inner blocks: record it as a failure, never
  // swallow it. serverStarted tells whether a server was left running.
  check("run: initialization completed without an unexpected error", false, `serverStarted=${serverStarted}; ${error?.message ?? String(error)}`);
} finally {
  // FIX-10: finish() and stopServer() run in an independent guaranteed
  // path: stopServer() sits in finish()'s finally, so the server always
  // shuts down even if finish() throws. A failure in either is itself a FAIL.
  try {
    suite.finish();
  } catch (error) {
    check("run: suite.finish() completed", false, error?.message ?? String(error));
  } finally {
    try {
      await stopServer();
    } catch (error) {
      check("harness: stopServer() completed", false, error?.message ?? String(error));
    }
    console.log("[ddl-role-guard-negative-control] harness stopped");
  }
  // The exit code follows the checks, not just finish(): finish() may
  // have thrown before setting it.
  if (failedChecks > 0) process.exitCode = 1;
}
