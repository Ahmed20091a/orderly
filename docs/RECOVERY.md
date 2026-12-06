# Recovery notes (what the backup does and does not hold)

Written 2026-12-02 (v10.1.39). Plain steps, no secret values. The encrypted backup was restored and verified in restore-drill run 47362047710 on 2026-12-04 against an isolated PostgreSQL 17 database; restored counts and SHA-256 checksums matched the encrypted baseline. Most recently, manual restore-drill run 47489523499 on 2026-12-05 (06:33:12Z-06:34:10Z, success, on the 120-minute gate, snapshot age 13 minutes) drilled the artifact of scheduled run 47488366832, made under the guard text. Before that, run 47472175691 (03:15:03Z-03:15:40Z, success) passed the same checks.

## What the backup holds

The db-backup workflow schedules:
- One daily run at `17 2 * * *`, not guarded: it always backs up.
- One run an hour at minute 23 (cron `23 * * * *`). Best-effort: GitHub sometimes fires it
  late or skips a slot. Each of these runs goes through a guard job first: it reads the newest
  non-expired `orderly-prod-backup` artifact and skips the backup when that artifact is under
  50 minutes old. With an hourly schedule the guard almost always decides to run; it stays as
  protection against a slot landing right after a manual backup. The guard counts artifacts,
  never runs, because a guard-skipped run concludes success but uploads nothing. A manual
  dispatch backs up unless it is sent with the `guard_test` input set to true.
- Every backup run starts by logging the age of the newest real artifact and the gap since the
  previous successful scheduled run, so a dropped or late slot is visible in the log. That step
  never fails the run.
- Seven-day retention for artifacts made by the hourly schedule.
- Thirty-day retention for daily and manual artifacts.

The restore-drill workflow runs weekly and can also be started
manually. It walks the scheduled `db-backup` runs newest first and uses
the newest one with an available, non-expired artifact. A completed,
successful scheduled run with no unexpired artifact is passed over: it is
either guard-skipped or its artifact has expired. Any other state fails
the drill: if the newest scheduled
run failed, is queued or is in progress, the drill stops and does not
fall back to an older successful run or a manually created artifact. It
requires the snapshot to be under 120 minutes old, measured from
`snapshot_epoch` in `backup-metadata.txt`.

These are configured schedules, not proof that jobs are currently
running. GitHub Actions billing restrictions may prevent execution.
Correction: the three-runs-in-three-days history was the daily cron
firing late — the hourly cron was only added in commit 38143d6 at
2026-12-04T23:24Z. Hourly schedule: observed to fire at least once.
Run 47469960271 landed 02:51:24Z, 51 minutes late for its 02:00Z slot,
and failed on the pre-round-4 text. Continuous hourly execution: not
yet established — the cron moved to `23 * * * *` in commit ce65bf49 at
03:04Z and no run has fired under it as of 03:30Z. The daily run
47471670377 succeeded 03:09:43Z-03:11:24Z, about 52 minutes late.
Update 2026-12-05 04:30Z: the 03:23Z and 04:23Z slots produced no run at all — two scheduled
fires in about five hours since the hourly cron was added. GitHub delays or drops scheduled
slots; the schedule is best-effort. No recovery-point number is claimed: the 1-2 hour figure
previously stated here is withdrawn. Update 09:30Z: the schedule is hourly again (`23 * * * *`)
plus the daily run. The 15-minute cron ran from 05:26Z to 09:30Z and bought no extra backups:
ten slots came due and two runs fired. The guard, the `guard_test` input and the 7/30-day retention
split stay, and every backup run now logs the age of the newest artifact and the gap since the
previous successful scheduled run. The guard's skip path and the drill's pass-over were both
observed live before the change: scheduled run 47495480518 skipped on a real artifact created
07:42:44Z, and drill 47495522700 passed over it, used artifact 15919357782 from 47488366832 at
an 84-minute snapshot age, and passed every check.
`pg_dump -n public -n auth` of the production database, age-encrypted, kept as a GitHub Actions artifact (workflow `db-backup`; scheduled runs keep 7 days, daily and manual runs keep 30 days). Each run is verified by restoring into a clean Postgres 17 in CI and comparing `scripts/backup-checks.sql` with `prod-checks.txt` for schema shape and table counts (note: `schema_md5` is a limited column-metadata fingerprint, not a full schema-definition fingerprint), and `scripts/backup-core-checks.sql` with `prod-core.txt` for per-table row counts and SHA-256 checksums using `scripts/compare-backup-core-checks.py`, which prints only table names with PASS/FAIL. The bundle also carries `prod-extensions.txt`, compared against the restored database in two parts (extensions on both sides must match exactly; Supabase-managed production-only extensions and the workflow-created restore-only `pg_trgm` are recorded as expected differences, anything else fails), and `prod-schema.sql`, diffed against a fresh schema-only dump of the restored database to prove policy, function, trigger, and index definitions match.
Included: all app tables (33) with RLS policies, functions, triggers, and `auth.users`, `auth.identities`, `auth.mfa_factors` (admin TOTP factor).
NOT included: Supabase dashboard settings, role passwords, Storage objects, Edge secrets, Vercel and GitHub settings.

## Storage objects
Orderly uses no Storage. No upload path exists in the code, and `storage.buckets` has 0 rows (checked 2026-12-02). Nothing to recover. If uploads are ever added, add a separate bucket export to the backup first.

## Auth settings (dashboard only, not in the dump)
Rebuild by hand in Supabase, Authentication, after a restore into a new project. Record these before an incident, from the live project:
1. Providers: Email on, "Confirm email" setting as live, Google provider on with its client ID and secret (secret is in the owner's Google Cloud console, not in this repo).
2. URL configuration: Site URL = https://orderly-eg.vercel.app, redirect allow-list = the /auth/callback URL.
3. MFA: TOTP enabled (the admin factor itself lives in `auth.mfa_factors` and comes back with the dump).
4. Password rules and session/JWT expiry as live.
5. Rate limits and SMTP: the app sends its own mail through Brevo, so Supabase SMTP is not used for app codes.
A restored project gets NEW API keys (anon, service role) and a new URL, unless the same project is restored in place.

## Role passwords and keys
- Database password (postgres) and the pooler/connection strings: Supabase, Project settings, Database, Reset password. After a reset, update `BACKUP_DB_URL` (GitHub secret) and the local vault. No Vercel env holds a Postgres URL: the deployed app reaches Supabase through the API keys, and no app code reads a database URL (checked 2026-12-06 against app code, `.env.example` and the deployed env names). A reset needs no redeploy.
- Role passwords for `authenticator`, `supabase_auth_admin` and the other platform roles are managed by Supabase and are not dumped (`pg_dump` is run without owners or passwords). They are not needed to restore the app.
- The anon key and the service role key are JWTs signed by the project secret; rotate them in Supabase, API settings, then update Vercel envs and redeploy.
- Vercel envs that must be re-set on a new project, from the name audit on 2026-12-06: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`, `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` (Brevo), `MAIL_FROM`, `MAIL_REPLY_TO`, `OWNER_NOTIFY_EMAIL`, `TRUSTED_PROXY`, `GATEWAY_SEAL_KEY`, `CRON_SECRET`, `ADMIN_CODE_PEPPER`, `RATE_LIMIT_SALT`, `VAPID_PRIVATE_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_SUBJECT`. Values live in the owner's password vault or the provider dashboard; the list here is names only. `ADMIN_BOOTSTRAP_TOKEN` is deliberately absent: it exists only to create the first admin and is removed once one exists, and it is not set in production.
- Rotating `RATE_LIMIT_SALT` resets every rate-limit identity, and rotating the VAPID pair kills every existing push subscription, so users re-subscribe. Both are safe to do during a rebuild, neither is safe to do casually.

## Restore steps (new empty Supabase project)
1. Download the newest `db-backup` artifact from GitHub Actions (owner account) and unzip it.
   Verify its SHA-256 checksum BEFORE decrypting:
   `sha256sum -c ./*.bundle.tar.gz.age.sha256`
   The downloaded artifact must contain exactly one checksum file. If zero or multiple
   checksum files are present, stop and investigate. The checksum file is
   `orderly-prod-YYYYMMDD-HHMM.bundle.tar.gz.age.sha256` (for example
   `orderly-prod-20261205-0311.bundle.tar.gz.age.sha256`), created by the workflow next to
   the encrypted bundle `orderly-prod-YYYYMMDD-HHMM.bundle.tar.gz.age` in the same directory.
   If the check fails, stop: do not decrypt or restore that bundle.
2. Decrypt the encrypted bundle with the authorized private key (`age -d`), then extract
   prod.dump, prod-checks.txt, prod-core.txt, prod-extensions.txt, backup-metadata.txt, and
   prod-schema.sql.
3. Create a new Supabase project. Do not restore anything before the project exists.
4. In the SQL editor enable extensions pgcrypto and pg_trgm as in the live project, and
   confirm they are available in the versions the live project uses.
5. Restore with fail-fast. First set RESTORE_DATABASE_URL in your shell to the new
   project's connection string (from the vault) — never write the real connection string
   into this document or the command line — then run:
   `pg_restore --no-owner --exit-on-error -d "$RESTORE_DATABASE_URL" prod.dump`
   (the restore drill uses this same command shape against its isolated PostgreSQL 17
   database; the archive itself contains the `public` and `auth` schemas selected by the
   backup). If pg_restore exits non-zero, stop: do not continue to the comparison steps.
6. Run `scripts/backup-checks.sql` on the new project and compare its table counts and schema checks with `prod-checks.txt` from the same encrypted artifact. Then run `scripts/backup-core-checks.sql` and compare every public/auth table's row count and deterministic SHA-256 checksum with `prod-core.txt` from that artifact using `scripts/compare-backup-core-checks.py`. Both comparisons must match exactly before continuing; count comparison alone is not sufficient.
Also compare `prod-extensions.txt` with a fresh extension inventory of the new project: extensions
on both sides must match exactly, and any one-sided extension must be an expected environmental
difference (Supabase-managed on the production side, workflow-created on the restore side) or the
check fails. And diff
`prod-schema.sql` against a fresh schema-only dump (`pg_dump --schema-only --no-owner
--no-privileges -n public -n auth`) of the new project; definition differences must fail the
check even when counts match.
7. Redo the Auth settings above, set Vercel envs to the new keys, redeploy.
8. Run /api/health and one login, then sign in as admin to test MFA: the TOTP factor returns
   with the dump. If it does not, follow docs/admin-mfa.md.

Measured automated backup/restore workflow duration: approximately 74 seconds. End-to-end
recovery time (RTO): not yet measured — the human steps above (new project, auth settings,
Vercel envs) are untimed.

## Full Supabase recovery verification status

A successful restore into an isolated PostgreSQL 17 container
does not establish successful recovery into a new Supabase project.

The following remain unverified until separately exercised:

- Supabase role and permission compatibility.
- Required extension availability and versions.
- Auth configuration restoration.
- Application connectivity using the restored project.
- Authentication and MFA behavior.
- Application health checks.
- External service configuration.

No full Supabase recovery certification is claimed.
