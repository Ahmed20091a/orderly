# DR readiness: what is proven, what is not (2026-12-04)

Read-only assessment. Nothing in this file changes production. Every number below was read
from the production database or from a GitHub Actions run on this date.

## a. Production vs restored core tables - PROVEN, numbers match

Workflow `db-backup` run 47329683646 (commit c12dfa4, 2026-12-04 11:57 UTC) dumped production,
restored the dump into an isolated Postgres 17, and ran `scripts/backup-core-checks.sql` on both
sides. The diff was empty and the log printed `CORE CHECK OK: core row counts and checksums match production`.

| check | production | restored copy |
| --- | --- | --- |
| orders | 289 / f7df27babfa451b50813efa783d6d20b | identical |
| sellers | 10 / c24a13636854cd0e59807d371d6b8f8c | identical |
| products | 2 / 01d8871595d9bea52ebc96613dd1707e | identical |
| order_items | 289 / f637acc803fb86fe5d661fa9cd50889e | identical |
| order_payments | 5 / fc48132f00584e5988b8e8b1b9f14b0c | identical |
| order_payments_amount_sum | 89800 | identical |
| orders_total_sum | 43470.00 | identical |
| auth_users | 12 | identical |
| auth_mfa_factors | 1 | identical |

Schema shape was compared too and matched: tables 36, rls_enabled 36, policies 41, triggers 34,
functions 157, indexes 73, constraints 153, schema_md5 89f290a155ea3eb4a45a2ab6ed4a81ae, plus
`RESTORE CHECK OK: restored copy matches production`. The permanent-refund guard still fires on
the restored copy (`REFUND GUARD OK`).

The owner-key link is separately proven by `restore-drill` run 47262685417 (commit 6103986,
2026-12-04 03:55 UTC): artifact 15806378103, `sha256sum -c` OK, decrypted with the owner's age
key, `pg_restore took 0 s`, `DRILL OK`. Its core numbers were taken from a backup made at
03:53:26Z, so two of them differ from today's values for a known reason: `sellers` checksum
2d79151a... because seller 195b0dcd was created at 05:34Z, and `auth_mfa_factors` was 2 because
the backup predates the 05:33Z deletion of the test account whose factor it still contained.

## b. Storage objects - NOT COVERED, and nothing is stored today

- `pg_dump` runs with `-n public -n auth` only. The `storage` schema and any file bytes are not
  in the dump.
- Production holds zero files: `storage.buckets` = 0, `storage.objects` = 0 (checked 2026-12-04).
- So there is nothing to lose right now, and no recovery path for files if uploads are ever added.
  If uploads ship, the backup must gain a bucket export first.

## c. Supabase native backups and PITR - PARTLY VISIBLE, plan-level setting NOT verified

- From the database: `archive_mode = on`, `wal_level = logical`,
  `archive_command = /usr/bin/admin-mgr wal-push %p >> /var/log/wal-g/wal-push.log`, i.e. WAL
  archiving (wal-g) is running on the instance. That is the machinery PITR rides on.
- Not visible from here: whether the project's plan has PITR switched on, its retention window,
  and whether a restore to a point in time has ever been exercised. Those are dashboard facts.
  There is no Supabase Management API token in the vault, so I could not read them. Reading them
  needs either the dashboard (I can open it in the browser on the owner's word) or a Management
  API token.
- Native daily backups: the same dashboard fact, unverified from here. The team's own encrypted
  dump is the one with proven evidence.

## d. What a complete recovery takes, and what is still missing

Steps (from docs/RECOVERY.md, now exercised in part): download the newest artifact, decrypt with
the owner's age key, create a new Supabase project, enable pgcrypto and pg_trgm,
`pg_restore --no-owner -n public -n auth`, compare counts, redo the Auth dashboard settings, set
new API keys in Vercel, redeploy, `/api/health`, one login, admin sign-in (the TOTP factor comes
back with the dump).

Measured timings: dump 38 s, restore under 1 s for this data size, encrypt under 1 s, artifact
upload 2 s, whole job 74 s. Human steps (new project, auth settings, Vercel envs) are the real
cost and are not timed anywhere.

Still missing for a certified DR position:
1. PITR: unverified (see c). Without it the recovery point is the last daily artifact, i.e. up to
   24 hours of loss; with it, minutes. Nobody has stated the acceptable RPO.
2. Auth dashboard settings are hand-rebuilt from a checklist that lives in a doc, not in the
   backup. No export exists.
3. Vercel and gateway secrets (Brevo SMTP, sealing key, cron secret) are re-entered by hand.
4. No storage coverage (b).
5. Artifacts live 30 days in the same GitHub org as the code; there is no off-site copy.
6. No timed end-to-end restore into a real Supabase project, only into a local Postgres 17.
7. docs/RECOVERY.md still says "Recovery has not been run against a real backup yet"; the drill
   of 2026-12-04 disproves that and the line needs updating.
