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
//   orderly_ddl_probe    -- the dangerous role: owns objects + wide defaults
//   orderly_ddl_dormant  -- benign extra role 1: wide defaults, owns nothing
//   orderly_ddl_tight    -- benign extra role 2: owns an object, tight defaults
// All three are NOLOGIN roles (they cannot sign in anywhere).
//
// Sequence, on one fresh test database:
//   1. baseline: the guard passes on the untouched database.
//   2. dormant wide defaults alone: the guard still passes (no false
//      positive -- a wide default with no objects is only a note).
//   3. a tight owner alone: the guard still passes (an object owned by
//      another role is only a note while its defaults are tight).
//   4. planted danger: the probe role gets wide defaults for anon /
//      authenticated / PUBLIC, then creates a table and a function as that
//      role (SET ROLE, so the objects are really owned by the probe role).
//      Behavioural proof: the new table really is readable by anon and the
//      new function really is executable by PUBLIC -- the leak is real, not
//      just a catalog row. The guard must now FAIL, naming the probe role.
//   5. cleanup (finally, even if a check above fails): drop the planted
//      objects, revoke the planted defaults, drop the three roles, then run
//      the guard once more -- it must pass again, proving the database is
//      clean and the guard clears.
//
// This script itself exits 0 only when the guard rejected the unsafe state
// (step 4) and passed everywhere else. A real database error is never
// swallowed as a pass: it propagates and fails the run.
import { startServer, stopServer, freshDb, createSuite } from "./lib/pg-harness.mjs";
import { checkDdlRoleGuard } from "./ddl-role-guard.mjs";

const PROBE_ROLE = "orderly_ddl_probe";
const DORMANT_ROLE = "orderly_ddl_dormant";
const TIGHT_ROLE = "orderly_ddl_tight";
const PROBE_TABLE = "ddl_probe_table";
const PROBE_FN = "ddl_probe_fn";
const TIGHT_TABLE = "ddl_tight_table";

const suite = createSuite("ddl-role-guard-negative-control");

await startServer();
const db = await freshDb();
const o = db.owner;
let planted = false;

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
}
async function cleanup() {
  // Objects first (the probe table's sequence goes with it via CASCADE).
  await o.query(`drop table if exists public.${PROBE_TABLE} cascade`);
  await o.query(`drop function if exists public.${PROBE_FN}()`);
  await o.query(`drop table if exists public.${TIGHT_TABLE} cascade`);
  const errors = [];
  for (const role of [PROBE_ROLE, DORMANT_ROLE, TIGHT_ROLE]) {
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

try {
  // 1. Baseline: untouched database, guard passes.
  const baseline = await checkDdlRoleGuard(o);
  suite.check("baseline: guard passes on the untouched test database", baseline.passed, baseline.violations.join(" | "));
  suite.check("baseline: DDL role is postgres", baseline.currentUser === "postgres", `current_user=${baseline.currentUser}`);

  // 2. Benign extra role 1: wide defaults, but owns no objects -> still passes.
  await o.query(`create role ${DORMANT_ROLE} nologin`);
  await o.query(`alter default privileges for role ${DORMANT_ROLE} in schema public grant select on tables to anon`);
  const dormant = await checkDdlRoleGuard(o);
  suite.check(
    "no false positive: a role with wide defaults that owns no objects does not fail the guard",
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
  suite.check("tight fixture: the object is really owned by the extra role", tightOwner === TIGHT_ROLE, `owner=${tightOwner}`);
  const tight = await checkDdlRoleGuard(o);
  suite.check(
    "no false positive: a role that owns an object but holds no wide defaults does not fail the guard",
    tight.passed && tight.warnings.some((w) => w.includes(TIGHT_ROLE)),
    tight.violations.join(" | "),
  );

  // 4. Planted danger: wide defaults for all three recipients, then objects
  //    really created as that role.
  await o.query(`create role ${PROBE_ROLE} nologin`);
  await o.query(`grant usage, create on schema public to ${PROBE_ROLE}`);
  await o.query(`alter default privileges for role ${PROBE_ROLE} in schema public grant select, insert on tables to anon`);
  await o.query(`alter default privileges for role ${PROBE_ROLE} in schema public grant usage, select on sequences to authenticated`);
  await o.query(`alter default privileges for role ${PROBE_ROLE} in schema public grant execute on functions to public`);
  await o.query(`set role ${PROBE_ROLE}`);
  await o.query(`create table public.${PROBE_TABLE} (id serial primary key, v text)`);
  await o.query(`create function public.${PROBE_FN}() returns int language sql stable as $$ select 1 $$`);
  await o.query(`reset role`);
  planted = true;
  const probeOwner = (await o.query(`select pg_get_userbyid(c.relowner) owner from pg_class c where c.relname = $1`, [PROBE_TABLE])).rows[0]?.owner;
  suite.check("planted fixture: the table is really owned by the probe role", probeOwner === PROBE_ROLE, `owner=${probeOwner}`);
  const leakedTable = (await o.query(`select has_table_privilege('anon','public.${PROBE_TABLE}','SELECT') ok`)).rows[0].ok;
  const leakedFn = (await o.query(`select has_function_privilege('public','public.${PROBE_FN}()','EXECUTE') ok`)).rows[0].ok;
  suite.check("planted fixture: the new table is really readable by anon (the leak is real)", leakedTable === true, `anon SELECT=${leakedTable}`);
  suite.check("planted fixture: the new function is really executable by PUBLIC (the leak is real)", leakedFn === true, `PUBLIC EXECUTE=${leakedFn}`);

  const caught = await checkDdlRoleGuard(o);
  suite.check(
    "negative control: the guard FAILS on the planted unsafe state",
    caught.passed === false && caught.violations.some((v) => v.includes(PROBE_ROLE)),
    caught.violations.join(" | "),
  );
  suite.check(
    "negative control: the failure names the exposed role, not a generic error",
    caught.violations.some((v) => v.includes(PROBE_ROLE) && v.includes("owns")),
    caught.violations.join(" | "),
  );
} finally {
  // 5. Guaranteed cleanup, then prove the guard clears on the clean database.
  // Cleanup errors are reported as a failing check, never thrown from here:
  // throwing out of finally would skip suite.finish() and stopServer().
  let cleanupErrors = [];
  try {
    cleanupErrors = await cleanup();
  } catch (error) {
    cleanupErrors = [error.message];
  }
  suite.check("cleanup: revokes, DROP OWNED and role drops reported no errors", cleanupErrors.length === 0, cleanupErrors.join(" | "));
  const after = await checkDdlRoleGuard(o);
  suite.check("cleanup: the guard passes again after the planted state is removed", after.passed, after.violations.join(" | "));
  const leftovers = (
    await o.query(`select count(*)::int n from pg_roles where rolname in ($1, $2, $3)`, [PROBE_ROLE, DORMANT_ROLE, TIGHT_ROLE])
  ).rows[0].n;
  suite.check("cleanup: no test role is left behind", leftovers === 0, `roles left=${leftovers}`);
  const leftoverObjects = (
    await o.query(`select count(*)::int n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ($1, $2)`, [PROBE_TABLE, TIGHT_TABLE])
  ).rows[0].n;
  suite.check("cleanup: no test object is left behind", leftoverObjects === 0 && planted === false, `objects left=${leftoverObjects}`);
}

suite.finish();
await stopServer();
