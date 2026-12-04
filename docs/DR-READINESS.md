# DR readiness: what is proven, what is not (2026-12-04)

Read-only assessment. Nothing in this file changes production. Historical run evidence below
describes the earlier MD5-based check; the updated SHA-256 workflow has not yet run.

## a. Production vs restored copy

The earlier `db-backup` run 47329683646 (commit c12dfa4) restored a production dump into isolated
PostgreSQL 17 and passed the previous core-table comparison (`CORE CHECK OK`) and schema comparison
(`RESTORE CHECK OK`). That historical result is not evidence that the new deterministic SHA-256
workflow has run.

The updated workflow captures a read-only baseline before the dump, exports one repeatable-read
snapshot, and runs the dump and both baseline queries against that same snapshot. The encrypted
artifact contains the dump plus both baseline files. The restore comparison checks every ordinary
and partitioned parent table in `public` and `auth`, and fails on zero tables, different table
sets, row-count differences, or SHA-256 differences.

## b. Storage objects - NOT COVERED / UNVERIFIED

The PostgreSQL dump includes `public` and `auth`, not Supabase Storage object bytes or a
Storage-specific recovery process. A current count of zero objects does not prove future recovery.
Evidence needed: a separate Storage export/restore procedure and a successful isolated restore
with object counts and content checksums.

## c. Supabase PITR and managed recovery - NOT COVERED / UNVERIFIED

This workflow does not invoke Supabase-managed PITR, establish the active plan's retention window,
or prove provider-managed daily backup recovery. Evidence needed: current dashboard/plan evidence
for PITR enablement and retention, plus a successful isolated managed PITR restore and application
checks. Provider-managed daily backup coverage requires its own plan evidence and restore exercise.

## d. Operational constraints

- `BACKUP_DB_URL` must use a direct/session-mode endpoint on port 5432. Transaction-pooler
  connections cannot be assumed to preserve an exported snapshot across separate sessions.
- The production connection is read-only (`default_transaction_read_only=on`) and no connection
  string or secret is printed.
- SHA-256 is computed over canonical JSONB rows in deterministic order. Hashes of small tables
  can be guessed offline if exposed, so baseline files are only kept inside the age-encrypted
  artifact and are never printed or uploaded separately.
- The negative control modifies one migration-name value in the disposable restored database only.
  It must be detected by the same per-table comparison, after which the disposable database is
  dropped.
- The workflow log markers are `RESTORE CHECK OK` for schema metadata and `CORE CHECK OK` for
  deterministic per-table count/hash comparison. These strings describe the updated checks only
  after a successful run; until then the new workflow is UNVERIFIED.

## e. Remaining recovery gaps

Storage object recovery, managed PITR, provider-managed daily backups, Auth dashboard settings,
external secrets, off-site artifact retention, and an end-to-end restore into a real Supabase
project remain separate recovery concerns. None is covered by the local PostgreSQL restore test.
