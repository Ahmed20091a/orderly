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
| 1 | `postgres` holds a wide default privilege in `public` | A 0138 regression: the tightened defaults came back. |
| 2 | A non-`postgres` role **both** owns objects in `public` **and** holds wide default privileges there | Its next object would leak access to `anon` / `authenticated` / `PUBLIC`. |

"Wide" means any default grant to `anon`, `authenticated` or `PUBLIC`,
on tables/views (SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES,
TRIGGER, MAINTAIN), sequences (USAGE, SELECT, UPDATE), functions (EXECUTE)
or types (USAGE). `PUBLIC` is a PostgreSQL pseudo-role: in an ACL it appears
as an empty grantee (`=r/postgres`), not as a literal role name. The guard
also reads global default-ACL rows (`defaclnamespace = 0`, no `IN SCHEMA`),
because 0138's `PUBLIC` function revoke lives there.

### What is NOT a violation

- A role with wide defaults that owns **no** objects in `public` (dormant:
  no exposure yet). Reported as a note.
- A role that owns objects in `public` but holds **no** wide defaults
  (tight owner: no exposure). Reported as a note.
- The DDL role not being `postgres`, **on its own**: if no role is actually
  exposed, the guard passes with a warning. A role change is still a security
  change and still needs the procedure below -- the guard proves there is no
  *current* exposure, it does not bless the new role.

The guard deliberately does **not** judge current grants on existing objects
or explicit grants the app makes on purpose: those are the ACL audit's job
(`scripts/acl-audit-check.mjs`). This guard is about the DDL-role
assumption only.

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
detects the unsafe state, on a real database:

1. Baseline: guard passes on the untouched test database.
2. Benign extra role 1 (`orderly_ddl_dormant`): wide defaults, owns nothing
   -- guard still passes (no false positive).
3. Benign extra role 2 (`orderly_ddl_tight`): owns a table, tight defaults
   -- guard still passes (no false positive).
4. Planted danger (`orderly_ddl_probe`): wide defaults for `anon` /
   `authenticated` / `PUBLIC`, then a table and a function really created as
   that role (`SET ROLE`). Behavioural proof: the new table really is
   readable by `anon` and the new function really is executable by `PUBLIC`.
   The guard must **fail**, naming the probe role.
5. Cleanup (in `finally`, even if a check fails): planted objects dropped,
   defaults revoked, all three test roles dropped; the guard must pass again.

The test roles are fixed names, `NOLOGIN`, and live only inside the throwaway
test database, which the harness drops afterwards. Never run the negative
control against production, and never put test SQL in a production migration.

## If the guard fails

1. Do not ship the change that moved DDL to another role.
2. Find the exposed role in the guard output: which objects it owns in
   `public`, and which wide defaults it holds.
3. Decide: either move DDL back to `postgres`, or run the role-change
   procedure below and re-run the guard until it passes.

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
