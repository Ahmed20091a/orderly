# Recovery notes (what the backup does and does not hold)

Written 2026-12-02 (v10.1.39). Plain steps, no secret values. Recovery has been run against a real backup: `restore-drill` run 47262685417 (2026-12-04) restored an
owner-key encrypted dump into an isolated Postgres and passed `DRILL OK`, and `db-backup` run 47329683646
compared production against a restored copy of the same dump and matched on every core table
(see `docs/DR-READINESS.md`). It has not been run against a *production incident* - no restore has ever
had to replace the live database. (owner holds the age key).

## What the daily backup holds
`pg_dump -n public -n auth` of the production database, age-encrypted, kept 30 days as a GitHub Actions artifact (workflow `db-backup`, 02:17 UTC). It restores into a clean Postgres 17 in CI every day and the table counts are compared (`scripts/backup-checks.sql`).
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
- Database password (postgres) and the pooler/connection strings: Supabase, Project settings, Database, Reset password. After a reset, update `BACKUP_DB_URL` (GitHub secret), `SUPABASE_*` and DB URL envs in Vercel, and the local vault.
- Role passwords for `authenticator`, `supabase_auth_admin` and the other platform roles are managed by Supabase and are not dumped (`pg_dump` is run without owners or passwords). They are not needed to restore the app.
- The anon key and the service role key are JWTs signed by the project secret; rotate them in Supabase, API settings, then update Vercel envs and redeploy.
- Vercel envs that must be re-set on a new project: SUPABASE URL and keys, NEXT_PUBLIC_SITE_URL, SMTP_* (Brevo), OWNER_NOTIFY_EMAIL, TRUSTED_PROXY, gateway sealing key, CRON secret. Keep the list in the owner's password vault.

## Restore steps (new empty Supabase project)
1. Download the newest `db-backup` artifact from GitHub Actions (owner account) and decrypt with the owner's age key: `age -d -i key.txt prod.dump.age > prod.dump`.
2. Create a new Supabase project. In the SQL editor enable extensions pgcrypto and pg_trgm as in the live project.
3. `pg_restore --no-owner -n public -n auth -d "<new connection string>" prod.dump` (ignore "already exists" for built-in schemas, read any other error).
4. Compare counts with `scripts/backup-checks.sql` on the new project and against `prod-checks.txt` shipped in the artifact.
5. Redo the Auth settings above, set Vercel envs to the new keys, redeploy, then run /api/health and one login.
6. Sign in as admin: the TOTP factor returns with the dump. If it does not, follow docs/admin-mfa.md.
