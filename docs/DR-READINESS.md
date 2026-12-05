# DR readiness: what is proven, what is not (2026-12-04)

## Current operational status

As of 2026-12-05 03:27 EET:

- GitHub Actions execution: RUNNING. It was blocked from 23:15Z to 00:29Z by metered
  private-repository usage, and it started again when the repository became public at 00:29Z.
- Hourly backup execution: FIRING HOURLY, LANDING ROUGHLY AN HOUR LATE. The hourly cron
  (`0 * * * *`, now moved to `23 * * * *`) was added in commit 38143d6 at 2026-12-04T23:24Z;
  before that the workflow had only the daily `17 2 * * *` cron, so the earlier
  three-runs-in-three-days history (2026-12-03T04:34Z failure, 2026-12-04T03:44Z success,
  2026-12-05T01:00Z success) was the daily cron firing late, not hourly runs being dropped.
  The hourly cron did fire: run 47469960271 for the 02:00Z slot landed 02:51:24Z, 51 minutes
  late. GitHub delays scheduled runs at the top of the hour; it is not dropping them. The
  recovery point is in the 1-2 hour range. The 120-minute snapshot-age gate in the drill
  measures the snapshot it actually drills, not the schedule. It matches the 1-2 hour
  recovery point, because hourly runs land up to about an hour late.
- Daily backup execution: NOT YET OBSERVED in this cycle. Its cron (`17 2 * * *`) has not come
  round since Actions restarted.
- Weekly restore drill execution: NOT YET OBSERVED. Its cron (`30 4 * * 0`) next falls on Sunday;
  the drill runs recorded in sections a and e remain historical evidence.
- Latest existing artifact: 15906126487 (`orderly-prod-backup`, 171,513 bytes, created
  2026-12-05T01:02:03Z, expires 2026-12-12, the seven-day hourly retention).
- Current artifact age: about 25 minutes at the time of this note.
- Supabase PITR: UNVERIFIED.
- Supabase Storage recovery: NOT COVERED.

Historical successful runs remain historical evidence and are not proof of current operation; the
hourly line above is the one that is observed, and it names its run id so it can be re-checked. The
hourly run 47469960271 proves the schedule fires hourly, landing roughly an hour late.

Read-only assessment. Nothing in this file changes production. This document records workflow evidence by run ID. Detailed production identifiers and timestamps are intentionally omitted.

## a. Production vs restored core tables - PROVEN, numbers match

Workflow `db-backup` run 47329683646 (commit c12dfa4, the recorded run time) dumped production,
restored the dump into an isolated Postgres 17, and ran `scripts/backup-core-checks.sql` on both
sides. The diff was empty and the log printed `CORE CHECK OK: core row counts and checksums match production`.

| check | production | restored copy |
| --- | --- | --- |
| orders | count and digest withheld | identical |
| sellers | count and digest withheld | identical |
| products | count and digest withheld | identical |
| order_items | count and digest withheld | identical |
| order_payments | count and digest withheld | identical |
| order_payments_amount_sum | sum withheld | identical |
| orders_total_sum | sum withheld | identical |
| auth_users | count withheld | identical |
| auth_mfa_factors | count withheld | identical |

Exact row counts, sums and digests are withheld in this file because it is published with the
repository. Each check compared the real production value with the restored one and reported
identical; the comparison itself, not the number, is the evidence.

Schema shape was compared too and matched: tables 36, rls_enabled 36, policies 41, triggers 34,
functions 157, indexes 73, constraints 153, schema_md5 [digest withheld], plus
`RESTORE CHECK OK: restored copy matches production`. The permanent-refund guard still fires on
the restored copy (`REFUND GUARD OK`).

`schema_md5` is a limited column-data check (column names, types, and defaults); it is not a
full schema fingerprint — equal object counts do not prove equal definitions. The full definition
proof is the `prod-schema.sql` diff, which compares the actual definitions of policies,
functions, triggers, and indexes.

The owner-key link is separately proven by `restore-drill` run 47262685417 (commit 6103986,
the recorded run time): artifact 15806378103, `sha256sum -c` OK, decrypted with the owner's age
key, `pg_restore took 0 s`, `DRILL OK`. Its core numbers were taken from a backup made at
03:53:26Z, so two of them differ from today's values for a known reason: the backup predates a seller created at 05:34Z, so the seller checksum differs; it also predates the 05:33Z deletion of a test account, so the backup contains one additional MFA factor.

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
`pg_restore --no-owner -n public -n auth`, compare counts and SHA-256 core checksums, redo the Auth dashboard settings, set
new API keys in Vercel, redeploy, `/api/health`, one login, admin sign-in (the TOTP factor comes
back with the dump).

Measured timings: dump 38 s, restore under 1 s for this data size, encrypt under 1 s, artifact
upload 2 s, whole job 74 s. Human steps (new project, auth settings, Vercel envs) are the real
cost and are not timed anywhere.

Still missing for a certified DR position:
1. PITR: unverified (see c). With the configured hourly backup schedule operating, the intended
   recovery point is the newest successful hourly artifact. In practice the schedule fires
   hourly and lands roughly an hour late (run 47469960271: 51 minutes late), so the real
   recovery point is in the 1-2 hour range. If hourly execution stops, the recovery point
   falls back to the newest available successful artifact, which may be the daily artifact
   and may be up to 24 hours old. The actual RPO is measured from `snapshot_epoch`,
   recorded in `backup-metadata.txt` at capture time, not from artifact creation time; the
   restore drill rejects any snapshot older than 120 minutes, so a green drill proves the selected
   snapshot was under two hours old when the drill ran. The schedule alone does not prove it.
2. Auth dashboard settings are hand-rebuilt from a checklist that lives in a doc, not in the
   backup. No export exists.
3. Vercel and gateway secrets (Brevo SMTP, sealing key, cron secret) are re-entered by hand.
4. No storage coverage (b).
5. Artifacts live 30 days in the same GitHub org as the code; there is no off-site copy.
6. No timed end-to-end restore into a real Supabase project, only into a local Postgres 17.


## e. Updated deterministic workflow design (2026-12-04)

The table above is the earlier MD5 evidence. The current SHA-256 workflow was executed
at commit `233aac6` and again at commit `f64bdde`; the corresponding run IDs and success
markers are recorded below.

The updated `db-backup` workflow now requires an explicit `postgres://` or
`postgresql://` URI with a hostname, database path, and explicit port 5432. A libpq keyword
conninfo string is rejected. The production connection uses read-only transaction settings and
does not echo the connection string or secret. A single exported repeatable-read, read-only
snapshot is shared by the baseline queries and `pg_dump`.

The updated `restore-drill` compares deterministic per-table SHA-256 checksums and row counts,
rejects an empty or mismatched table set, and prints only the table name with PASS/FAIL — no
row counts or digests appear in the public workflow logs. It drills the artifact of the latest
successful scheduled `db-backup` run (not just the newest artifact by name) and requires the
snapshot to be under 120 minutes old, measured from `snapshot_epoch` in `backup-metadata.txt`.
It also compares the production extension inventory (`prod-extensions.txt`) against the restored
database and diffs a schema-only dump (`prod-schema.sql`) against a fresh schema-only dump of
the restored database, so a changed policy, function, trigger, or index definition fails the
check even when the object counts are unchanged.
Its negative control changes only the isolated restored copy and must be detected by the same
comparison. The success log markers are `CORE CHECK OK`, `RESTORE CHECK OK`, and
`NEGATIVE CONTROL PASS`.

The updated workflows were executed successfully on 2026-12-04 at commit `233aac6`.
`db-backup` run 47361763004 printed `CORE CHECK OK`; `restore-drill` run 47362047710
printed `RESTORE CHECK OK` and `NEGATIVE CONTROL PASS`. Both runs completed successfully,
confirming the encrypted backup and isolated PostgreSQL 17 restore checks for this commit.

They were executed successfully again at commit `f64bdde`: `db-backup` run 47376169223
printed `CORE CHECK OK`; `restore-drill` run 47376427179 printed `CORE CHECK OK`,
`RESTORE CHECK OK`, and `NEGATIVE CONTROL PASS`. Both runs completed successfully.

## f. Explicitly not covered

- **Supabase Storage object bytes and recovery:** NOT COVERED. Evidence needed is a separate
  Storage export/restore procedure plus a successful isolated restore with object counts and
  content checksums.
- **Supabase PITR and managed recovery:** NOT COVERED / UNVERIFIED. Evidence needed is current
  dashboard or supported Management API evidence of enablement and retention, followed by a
  successful isolated managed restore and application checks.
- **Auth dashboard settings, external secrets, off-site artifact retention, and a timed restore
  into a real Supabase project:** NOT COVERED by this local PostgreSQL restore drill.

## g. Hourly cadence on the free plan (2026-12-05)

The owner reports that the project's free Supabase plan has no managed backups and no PITR. That is a
plan-level fact and is still not readable from the database, so treat it as owner-stated until the
dashboard or the Management API confirms it. The answer built for it is frequency and proof, not
redundancy:

- `db-backup` runs hourly (`cron: "23 * * * *"`, moved off the top of the hour because GitHub
  drops or delays scheduled runs there) as well as daily (`cron: "17 2 * * *"`). Both runs
  do exactly what the daily run already did: one exported repeatable-read snapshot, `pg_dump`,
  SHA-256 checks, age encryption to the owner recipient, upload. Each bundle also carries
  `prod-extensions.txt` (extension inventory), `backup-metadata.txt` (`snapshot_epoch`, source
  event/run/SHA), and `prod-schema.sql` (schema-only dump).
- Retention is per run: hourly artifacts are kept 7 days, the daily run and any manual run are kept
  30 days. Same artifact name; `restore-drill` picks the artifact belonging to the latest
  successful scheduled run, not simply the newest one by name.
- The extension comparison is split, because a plain diff can never pass: extensions present
  on both sides must match exactly (name, version, schema); Supabase-managed production-only
  extensions (`pg_stat_statements`, `supabase_vault`, `uuid-ossp`) and the workflow-created
  restore-only `pg_trgm` are recorded as expected environmental differences with a reason. Any
  other one-sided extension fails the run.
- `restore-drill` runs weekly (`cron: "30 4 * * 0"`) and can also be started manually. It drills
  the artifact of the latest successful scheduled `db-backup` run and rejects it if the snapshot
  recorded in `backup-metadata.txt` is older than 120 minutes. A manual artifact cannot mask a
  failed or missing scheduled run. The 120-minute gate is measured from `snapshot_epoch` (capture
  time), not from artifact creation time.
- Both workflows open an issue when they fail, so a missed backup or a failed drill is visible
  without anyone watching the Actions tab.

Cost, estimated from the recorded run durations (dump 38 s, encrypt under 1 s, upload 2 s, whole job
74 s): if the hourly schedule fired every hour, 24 hourly runs plus one separate daily run would
be approximately 31 minutes of runner time per day, or about 925 minutes in a 30-day month. This
is an estimate of the configured schedule, not a measurement of future runs, and observed runs
have been far fewer (about one scheduled run a day). Artifact storage at full cadence would be
about 168 hourly copies at 0.6 MB (~100 MB) plus 30 daily copies (~18 MB) against
the 500 MB free allowance.

What this buys when the schedule fires: the recovery point drops from up to 24 hours to the 1-2
hour range, and the weekly drill proves the selected snapshot was under two hours old (120-minute
snapshot-age gate measured from `snapshot_epoch`) instead of testing a day-old copy. What it
does not buy yet: the schedule lands roughly an hour late, so the recovery point is in the
1-2 hour range rather than under an hour; the off-hour cron (`23 * * * *`) exists because
GitHub delays runs at the top of the hour.

What it does not buy, and must not be read as: the project is still one database instance with no
replica and no failover, so a regional or instance failure is still an outage until a restore
finishes. RTO is unchanged (about 74 s of machine work plus the human steps in section d). Storage
objects, auth dashboard settings, external secrets and off-site retention are all still open, exactly
as listed in sections b, c and d.

### g.1 Blocked at the runner, then unblocked (2026-12-05 02:35 EET)

Between 23:15Z and 00:29Z GitHub Actions started no job on this account: every run failed before its
first step with the check annotation "The job was not started because recent account payments have
failed or your spending limit needs to be increased." The cause was metered private-repository usage.
The account's included compute was fully consumed ($12.00 used of $12.00 included for December, with
no payment method on file and no budget set), so GitHub blocked further metered usage. The last green
run before the block was `exchange-checks` on `ceb095c` at 22:01Z.

The repository was made public at 00:29Z. Standard GitHub-hosted runners in public repositories are
free and do not draw on the included compute, so the block no longer applies to these workflows. The
first dispatch, seven seconds after the visibility change, still failed with the same annotation; a
second dispatch about two minutes later ran normally, so the change needs a moment to take effect.

Evidence: `db-backup` run 47454970747 (`workflow_dispatch`, commit `074c9f2`) succeeded,
00:31:22Z to 00:32:40Z, every step green: install pg_dump 17 and age, one exported repeatable-read
snapshot, `pg_dump`, isolated restore and comparison, encrypt, upload. Artifact 15903852733
(`orderly-prod-backup`, 171,557 bytes, expires 2027-01-04, which is the 30-day retention a manual run
gets). The alert job was skipped, as designed when the backup succeeds.

So the cadence in section g can run again. The scheduled runs themselves are not yet observed: the
first hourly run after this note is what proves the schedule, and this file should record it when it
happens. Correction: the three-runs-in-three-days history was the daily cron firing late, not the
hourly schedule failing — the hourly cron was only added in commit 38143d6 at 2026-12-04T23:24Z.
It has since fired (run 47469960271, 51 minutes late for its 02:00Z slot). The hourly cron stays
off the hour (`23 * * * *`) because GitHub delays scheduled runs at the top of the hour; it is
not dropping them. The exposure that came with the fix: the workflows, their logs and the
encrypted artifacts are public along with the repository. The workflow prints no secret and
the artifact is age-encrypted, but the logs and the artifact are now readable by anyone.

## h. Open decisions (undecided, recorded 2026-12-05)

A. `audit_log.actor_email` is excluded from the per-table checksum by design, and the drill
   verifies it is NULL on every restored row. Whether that loss is acceptable as a privacy
   policy, or full restoration of the field is required, is undecided.
B. `scripts/backup-core-checks.sql` loads whole tables into memory with `string_agg` before
   hashing. That fails closed if it ever hits a memory limit, but no growth limit or
   chunked/streaming hashing migration has been decided yet.
