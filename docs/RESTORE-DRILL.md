# Restore drill: encrypted baseline, owner key, isolated restore

The manual drill verifies the real age-encrypted backup, restores it into an isolated PostgreSQL 17
container, compares the schema checks and deterministic per-table row counts/SHA-256 checksums
against the baseline captured from the exact same production snapshot, then runs a negative control
against the restored copy only. The workflow never connects to production.

## Backup artifact contents

The daily workflow exports one repeatable-read, read-only production snapshot, captures both
baselines before the dump, and runs `pg_dump --snapshot` against that same snapshot. The dump and
both baseline files are packed together and age-encrypted as one artifact. No plaintext baseline
is uploaded separately or printed in logs.

`BACKUP_DB_URL` must use a direct/session-mode PostgreSQL endpoint on port 5432 so the exported
snapshot remains available to the baseline and dump connections. The workflow rejects another port.
The production session uses `default_transaction_read_only=on` and explicit read-only transactions.
The connection string and secrets are never echoed.

Checksums use SHA-256 over a stable JSONB serialization of each row, with stable canonical row
ordering. Small-table hashes can be vulnerable to offline guessing if exposed; they therefore
remain inside the encrypted bundle and must not be logged or uploaded separately.

## Drill procedure

1. The owner supplies the repository secret `RESTORE_AGE_KEY` for the manual workflow run.
2. The workflow downloads the newest encrypted bundle and verifies its SHA-256.
3. It decrypts the bundle using process substitution; the private key is not written to disk.
4. It restores the dump into a disposable local PostgreSQL 17 database.
   The drill currently tolerates a non-zero `pg_restore` exit (`restore-drill.yml` invokes it with `|| true`) because the schema and core-data comparison is the acceptance gate; a real recovery must not copy this tolerance, and every `pg_restore` error must be understood and explained before continuing.
5. It compares schema metadata and every public/auth table. The comparison fails for zero tables,
   a different table set, a count mismatch, or a SHA-256 mismatch. Each table prints expected and
   actual count/hash with PASS or FAIL.
6. It verifies every restored `public.audit_log.actor_email` value is NULL, matching the sanitizer's
   restore behavior.
7. It changes one `public.schema_migrations` row and one `public.audit_log.action` value on the
   isolated restored copy only, repeats the comparison, and requires both changes to be detected.
   The database is dropped by the cleanup trap.

Expected successful log markers:
- `RESTORE CHECK OK: restored schema metadata matches encrypted baseline`
- `CORE CHECK OK: every restored table count and SHA-256 matches encrypted baseline`
- `AUDIT LOG SANITIZE OK: actor_email is null on every restored audit_log row` and
- `NEGATIVE CONTROL PASS: schema_migrations and audit_log tampering were detected`

## NOT COVERED / UNVERIFIED

- **Supabase Storage objects:** the PostgreSQL dump does not prove recovery of Storage buckets or
  object bytes. Evidence needed: a separate documented export/restore and a successful isolated
  object restore with object counts and content checksums.
- **Supabase PITR:** this drill does not invoke or verify managed point-in-time recovery. Evidence
  needed: an isolated managed PITR restore and application-level verification, plus verified plan
  retention settings.
- **Supabase-managed daily backups and provider recovery:** this workflow does not prove the
  provider's managed recovery guarantees. Evidence needed: current plan/dashboard evidence and a
  successful managed recovery exercise.

Do not claim any of these capabilities are covered by this PostgreSQL restore drill.
