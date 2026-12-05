# Default privileges and the DDL role (migration 0138)

## The assumption

Migration `0138_default_privileges_tighten.sql` tightens default privileges
**for role `postgres` only**:

```sql
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke execute on functions from anon, authenticated;
alter default privileges for role postgres
  revoke execute on functions from public;
```

Every object created afterwards **by `postgres`** therefore gets no automatic
grant to `anon`, `authenticated` or `PUBLIC`. Objects created by any other
role do not get this protection: PostgreSQL applies the *creating role's*
default privileges, and a role whose defaults were never tightened falls back
to the wide defaults (new tables readable/writable by `anon` /
`authenticated`, new functions executable by `PUBLIC`).

So the whole of 0138 rests on one assumption: **production DDL runs as role
`postgres`**. The migration itself, and its test
(`scripts/default-privileges-check.mjs`), never check who the DDL role is --
a role change would pass both silently and leak access on the next object
that role creates.

## The guard

`scripts/ddl-role-guard.mjs` checks the assumption against the live
PostgreSQL catalogs (`pg_roles`, `pg_default_acl`, `pg_class`,
`pg_namespace`, `pg_proc`, `pg_type`), on the test database built by
`scripts/lib/pg-harness.mjs`. It is read-only (SELECT only), uses the test
database connection, and never touches production.

It reads the DDL role from the live session (`current_user`), not from an
environment variable name or a comment in a file.

### What counts as a violation

| # | Violation | Why it fails |
|---|-----------|--------------|
| 1 | The DDL role is not `postgres` (`current_user` or `session_user` read from the live session) | A DDL-role change is a security change: it fails loudly until the expected role, its migration, the guard and these docs are updated together (see the role-change procedure below). |
| 2 | `postgres` holds a wide default privilege in `public` | A 0138 regression: the tightened defaults came back. |
| 3 | A non-`postgres` role holds wide default privileges in `public` **and** owns objects there **or** can create objects there | Its next object (or one it already owns) would leak access to `anon` / `authenticated` / `PUBLIC`. |

"Wide" means any default grant to `anon`, `authenticated` or `PUBLIC`,
on tables/views (SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES,
TRIGGER, MAINTAIN), sequences (USAGE, SELECT, UPDATE), functions (EXECUTE)
or types (USAGE). `PUBLIC` is a PostgreSQL pseudo-role: in an ACL it appears
as an empty grantee (`=r/postgres`), not as a literal role name. The guard
also reads global default-ACL rows (`defaclnamespace = 0`, no `IN SCHEMA`),
because 0138's `PUBLIC` function revoke lives there.

### Ownership vs the ability to create

Owning an object and being able to create one are two different exposures,
and the guard checks both:

- **Ownership** is the past: the role already owns objects in `public`
  (tables, partitioned/foreign tables, views, materialized views, sequences,
  functions, and standalone types: base, composite, domain, enum, range,
  multirange). Dependent types do not count: array types and shell types
  are not independent objects, and a table/view's row type is not a
  standalone composite -- the distinction is the linked `pg_class` row:
  a standalone composite type's row is `relkind = 'c'`, while a table's
  row type points at a row of `relkind = 'r'` (and likewise `'v'`/`'m'`
  for views). A custom base type is covered the same way (`typtype =
  'b'`); in the test database it is planted with `hstore`, a real contrib
  base type, because a base type cannot be created in pure SQL (its I/O
  functions cannot return a shell type in SQL or PL/pgSQL).
- **CREATE capability** is the future: the role holds `CREATE` on schema
  `public` -- by direct grant, via `PUBLIC`, or inherited through role
  membership (checked with `has_schema_privilege`, which resolves all
  three). A role with wide defaults and CREATE can create its first object
  at any moment and leak access on it, so it is a violation **even with
  zero objects today**. The negative control proves this with
  `orderly_ddl_create_capable`: wide defaults, CREATE, no objects -- and
  the guard fails, naming the role and CREATE, without anything ever being
  created with it.

### Global defaults vs schema defaults

`pg_default_acl` has two different scopes, and only one of them is
public-object exposure:

- **Global defaults** (`defaclnamespace = 0`, no `IN SCHEMA`) apply to
  objects in every schema, including `public`. A global function default to
  `PUBLIC` is a real exposure, and 0138's `PUBLIC` function revoke lives
  there -- the guard evaluates them.
- **Schema defaults** (`defaclobjtype = 'n'`) are defaults for *future
  schemas* (who gets `USAGE` / `CREATE` on a schema that does not exist
  yet). They say nothing about objects inside `public`, so the guard
  **excludes `objtype = 'n'` from the exposure evaluation**: a wide schema
  default alone never fails the guard. The negative control proves this
  with `orderly_ddl_schema_wide`, which holds wide global schema defaults
  and still passes -- while the guard's output still lists the `'n'` row,
  proving the exclusion is a decision, not blindness.

### What is NOT a violation

- A role with wide defaults that owns **no** objects in `public` **and**
  cannot `CREATE` objects there (dormant: no exposure yet -- it has no way
  to turn the wide default into a leaked object). Reported as a note.
- A role that owns objects in `public` (or can `CREATE` there) but holds
  **no** wide defaults (tight owner/creator: no exposure). Reported as a
  note.
- A role with wide **schema** defaults only (see above): defaults for future
  schemas are not exposure of objects in `public`. Reported as nothing at
  all -- the row is listed in the guard output, but it is not evaluated.

The DDL role not being `postgres` is **not** in this list: since the review
of 2026-12-05, a DDL-role change fails the guard outright (violation 1),
even for a tight role. The earlier OR formulation (pass if no role is
exposed) was withdrawn: the guard must prove the role is `postgres`, not
merely that nothing leaked yet.

The guard deliberately does **not** judge current grants on existing objects
or explicit grants the app makes on purpose: those are the ACL audit's job
(`scripts/acl-audit-check.mjs`). This guard is about the DDL-role
assumption only.

### What the guard proves -- and what stays UNVERIFIED

**Proven (test path).** The guard runs on the same connection that applied
the migrations in the test path: `scripts/lib/pg-harness.mjs` `freshDb()`
creates one owner client, applies every migration file with that client's
own queries (`for (const file of migrations) await
owner.query(migrationSql(file))`), and returns that same client as
`db.owner`; the guard CLI runs `checkDdlRoleGuard(db.owner)`. The CLI
also proves the linkage on every run: it reads `public.schema_migrations`
(142 rows on a fresh database) from the same connection, so the identity
it checks is the migration executor's identity -- tied to the actual
DDL-execution connection, not to an environment-variable name or a
comment. In CI the same path runs against the `postgres:16` service as user
`postgres`. No secret is read anywhere in this path.

One version difference the tests encode: on PostgreSQL 19, `ALTER TYPE
<range> OWNER TO <role>` also transfers the range's multirange; on
PostgreSQL 16 it does not. The negative control therefore checks the
multirange owner and transfers it explicitly when it is still `postgres`,
and verifies every planted type's owner individually -- the CI failure
of 2026-12-05 (run 47509995411, only 3 of 4 types probe-owned on PG 16)
is exactly what caught this.

**UNVERIFIED (production).** The guard never connects to production, so it
does **not** prove that production DDL runs as `postgres`. The only live
evidence for production is the earlier production check (see
`docs/RUNNING-RECORD.md`): `postgres` is the only object owner in `public`,
and 0138 is applied there. If production DDL ever moves to another role,
that change needs its own review and its own evidence -- this guard cannot
bless it.

## Running it

```bash
npm run test:ddl-role-guard        # guard + negative control
npm run test:default-privileges    # the 0138 test itself (kept, unchanged)
npm run test:db                    # full database suite; includes both
```

CI runs it: `.github/workflows/exchange-checks.yml`, job
`database-security`, runs `npm run test:db` on every push to `main` and every
pull request, against a real `postgres:16` service (user `postgres`). No
production secret is used anywhere in this path.

## Negative control

`scripts/ddl-role-guard-negative-control.mjs` proves the guard really
detects the unsafe state, on a real database (44 checks):

1. Baseline: guard passes on the untouched test database.
2. Benign extra role 1 (`orderly_ddl_dormant`): wide defaults, owns nothing
   **and** verified to lack `CREATE` on `public` -- guard still passes (no
   false positive). The no-`CREATE` proof is what makes this dormant
   instead of dangerous.
3. Benign extra role 2 (`orderly_ddl_tight`): owns a table, tight defaults
   -- guard still passes (no false positive).
4. Wide **global schema defaults** alone (`orderly_ddl_schema_wide`):
   guard still passes, and its output still lists the `'n'` row -- proving
   the exclusion is a decision, not blindness.
5. A non-postgres DDL role, tight: the guard runs with `current_user` set
   to the tight role (`SET ROLE`) -- it must **fail** on identity, naming
   the role and saying a role change needs review. `session_user` still
   reads `postgres`, proving the two identities are distinct.
6. Create-capable (`orderly_ddl_create_capable`): wide defaults plus
   `CREATE` on `public`, **zero objects** -- the guard must **fail**,
   naming the role and `CREATE`. Nothing is created with this role: the
   point is the state before the first object exists.
7. Membership-inherited `CREATE` (`orderly_ddl_member`, member of
   `orderly_ddl_creator_group`): wide defaults, no objects, `CREATE`
   inherited through the group -- the guard must **fail**, proving the
   `CREATE` check resolves membership. The group itself (`CREATE`, no wide
   defaults) is only a note.
8. Planted danger (`orderly_ddl_probe`): wide defaults for `anon` /
   `authenticated` / `PUBLIC`, then a table, a function, a view, a
   partitioned table, a materialized view, a standalone composite type, a
   domain, an enum, a range, a multirange, a foreign table and a table
   using a probe-owned base type really created as that role (`SET ROLE`).
   Behavioural proof: the new table really is readable by `anon`, the new
   function really is executable by `PUBLIC`, the new view really is
   readable by `anon`, and the new sequence really grants `USAGE`/`SELECT`
   to `authenticated`. Every planted type's owner is verified
   individually (domain, enum, range, multirange, composite, base), and
   the composite is proven standalone (`pg_class` `relkind = 'c'`). The
   guard must **fail**, naming the probe role, and its owners map must
   list all 13 probe-owned object kinds. (The range/multirange are
   created as `postgres` and their ownership is then transferred to the
   probe role: a plain role cannot `CREATE TYPE AS RANGE`, and the
   multirange transfer is version-dependent -- see above. The base type
   is `hstore`: a base type cannot be created in pure SQL, so it is
   created as `postgres` and its ownership is transferred the same way.
   Before creating it the test checks `pg_extension`: if `hstore`
   already exists, the test refuses the contaminated fixture with a
   clear message instead of using it indiscriminately. The refusal is
   an expected, tagged outcome (see step 9), not a failing check, and
   the test records that the extension pre-existed before refusing, so
   the final "not deleted" assertion runs in the natural case too.
9. Cleanup (in `finally`, even if a check fails): `RESET ROLE` first (a
   planting failure can leave the session `SET ROLE` to a test role),
   planted objects and the foreign server dropped, defaults revoked, all
   seven test roles dropped; then the guard must pass again, with no test
   role, no test object, no test type, no default-ACL row for a test role,
   no test foreign server and no test extension left behind. Two
   robustness rules: (FIX-04) roles are created gradually, so cleanup
   checks each role's existence in `pg_roles` first and silently skips a
   role that was never created -- a failure after the first two roles
   must not report spurious errors for the other five, while a role that
   exists is still revoked, `DROP OWNED BY`'d and dropped, with real
   errors recorded; (FIX-05) the `hstore` extension is dropped only when
   this test created it -- a pre-existing extension survives cleanup
   untouched, and the leftover-type check does not count its type.
   Partial-failure behaviour is tested deliberately with test-only env
   vars (unset in normal runs, including CI): `DDL_GUARD_FAIL_AT=roles2`
   fails after the first two roles, `DDL_GUARD_FAIL_AT=midplant` fails
   mid-planting, `DDL_GUARD_PREEXISTING_EXTENSION=1` installs `hstore`
   before step 8 so the refusal must trigger and cleanup must not
   delete it. Run-cycle contract (FIX-06): an injected failure is thrown
   tagged with its kind and caught explicitly -- never rethrown past
   cleanup -- so `suite.finish()` and `stopServer()` always run, and the
   exit code is 0 exactly when no check failed. The injection verdict
   passes only when the exception is exactly the expected one AND every
   cleanup assertion passed; any unexpected error is recorded as a
   failing check, and a cleanup or guard-after-cleanup failure is still
   a FAIL. Cleanup also proves `RESET ROLE` worked (the session reads
   `current_user=postgres` again). (FIX-08) the role-existence query
   lives inside error handling: if it fails, the failure is recorded
   and cleanup moves on to the next role. (FIX-09) `postgres_fdw`
   ownership is tracked like `hstore`: a pre-existing `postgres_fdw`
   is used but never deleted, only one the test created is dropped
   (after the foreign server is gone), with an assertion proving the
   result. All four runs, via `npm run test:ddl-role-guard`, exit 0:
   normal (guard 5/5, negative control 44/44), `roles2` (16/16),
   `midplant` (31/31), pre-existing extension (30/30, refusal proven
   and the extension still present). A fifth scenario
   (`DDL_GUARD_UNEXPECTED_ERROR=1`) throws an untagged error mid-test:
   the run records `run: no unexpected error` as FAIL, still cleans up,
   still finishes and stops, and exits 1 (27/28) -- proving the
   unexpected-error path never passes as success. Harness lifecycle
   (FIX-10): `startServer()` and `freshDb()` run inside the outer try,
   with `serverStarted` recorded after `startServer()` succeeds, so an
   initialization failure is recorded as a failing check; `stopServer()`
   sits in `suite.finish()`'s finally, so the server always shuts down
   even if `finish()` throws; the exit code follows the checks. The raw
   logs of all five runs -- command, exit code, assertion counts,
   injection verdict, every cleanup line, `harness stopped` -- are kept
   in `docs/RUNS/shopify-13-round5.log` (FIX-12), not just summarized in
   chat. Round 6 (FIX-13): the pre-existing-extension setup block is the
   first step inside the inner try (the one with the cleanup finally),
   not after initialization -- so a failure creating the extension still
   runs the full inner cleanup instead of skipping it; the scenario was
   re-run after the move (guard 5/5, negative control 30/30, exit 0).
   Round 6 (FIX-14, proof only, no code change): `stopServer()` before
   `startServer()` is a safe no-op; after a failed `freshDb()` it drops
   the created database and stops the server; a second call is a safe
   no-op; and a `stopServer()` failure cannot hide a test failure --
   the only exit-code assignment in `stopServer()` sets it to 1, never
   clears it, and the negative control sets exit 1 from the checks
   after `stopServer()` runs (probe: `.tmp/fix14-probe.mjs`, 6/6, raw
   log in `docs/RUNS/shopify-13-round6.log`). Round 6 (FIX-15): a sixth
   run with a wrong `DATABASE_URL` proves the init-failure path records
   FAIL (`run: initialization completed without an unexpected error`,
   serverStarted=false), still finishes and stops, and exits 1 (0/1).
   Production DDL-role identity stays UNVERIFIED (see above).

Cleanup note: revoking a function's `PUBLIC` execute leaves a residual
`{role=X/role}` default-ACL row (the owner's own `EXECUTE`), and `DROP ROLE`
refuses while that row exists. Cleanup therefore runs `DROP OWNED BY <role>`
after the revokes: it removes default-privilege entries and any object the
role still owns, so the role can be dropped and nothing is left behind.

The test roles are fixed names, `NOLOGIN`, and live only inside the throwaway
test database, which the harness drops afterwards. Never run the negative
control against production, and never put test SQL in a production migration.

## If the guard fails

1. Do not ship the change that moved DDL to another role.
2. If the failure is **identity** (the DDL role is not `postgres`): the
   role change itself is the problem, not any object. Either move DDL back
   to `postgres`, or run the role-change procedure below -- the guard will
   keep failing until the new role is reviewed, migrated, and the guard
   and these docs are updated for it.
3. If the failure is **exposure**: find the exposed role in the guard
   output -- which objects it owns in `public`, whether it can `CREATE`
   there (directly, via `PUBLIC`, or through membership), and which wide
   defaults it holds -- then revoke the wide defaults, the `CREATE`
   capability, or the role itself, and re-run the guard until it passes.

## Changing the DDL role (procedure)

Changing the migration role is a security change, not a configuration tweak.
Before any new role runs DDL:

1. Review the new role's default privileges in `public` (and globally, for
   functions) -- `select * from pg_default_acl where defaclrole = '<role>'::regrole`.
2. Review which objects in `public` it already owns.
3. Review the grants it gives to `anon`, `authenticated` and `PUBLIC`.
4. Write a migration that tightens the new role's default privileges the same
   way 0138 tightened `postgres` (revoke tables / sequences / functions, plus
   the global `PUBLIC` function revoke).
5. Update this guard, its tests and this document for the new role.
6. Prove the tests pass (`npm run test:ddl-role-guard` and `npm run test:db`)
   before treating the role change as safe.

Do not edit migration 0138 to close this item: any change to it needs its
own technical justification and must stay minimal.
