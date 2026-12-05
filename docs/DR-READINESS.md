# DR readiness: what is proven, what is not (2026-12-04)

## Current operational status

As of 2026-12-05 06:35Z (08:35 EET). All times in this section are UTC, with EET where noted.

- GitHub Actions execution: RUNNING. It was blocked from 23:15Z to 00:29Z by metered
  private-repository usage, and it started again when the repository became public at 00:29Z.
- Hourly schedule: TWO REAL SCHEDULED BACKUPS OBSERVED under the guard text, and the guard
  observed deciding both ways. CONTINUOUS HOURLY EXECUTION: NOT YET ESTABLISHED. The schedule
  ran every 15 minutes from commit b4b8391 (05:26Z) until the owner put it back to hourly
  `23 * * * *` at 09:30Z, because the 15-minute cadence delivered no more backups in practice
  (see the 09:30Z update below). The earlier
  hourly cron (`0 * * * *`, then `23 * * * *`) was added in commit
  38143d6 at 2026-12-04T23:24Z; before that the workflow had only the daily `17 2 * * *`
  cron, so the earlier three-runs-in-three-days history (2026-12-03T04:34Z failure,
  2026-12-04T03:44Z success, 2026-12-05T01:00Z success) was the daily cron firing late, not
  hourly runs being dropped. The one observed hourly run, 47469960271 for the 02:00Z slot,
  started 02:51:24Z (51 minutes late) and FAILED on the pre-round-4 text. The hourly cron
  moved to `23 * * * *` in commit ce65bf49 at 03:04Z; as of 03:30Z no run has fired under the
  new cron. The 120-minute snapshot-age gate in the drill measures the snapshot it actually
  drills, not the schedule. No recovery-point number is claimed: the 1-2 hour figure
  previously stated here is withdrawn (see the 04:30Z update below).
  Update 2026-12-05 04:30Z: the 03:23Z and 04:23Z slots produced no run at all — two
  scheduled fires in about five hours since the hourly cron was added. GitHub delays or
  drops scheduled slots; the schedule is best-effort. Commit b4b8391 first put the workflow on
  the 15-minute cron `*/15 * * * *` with a guard job; at 09:30Z the owner put it back to the
  hourly cron `23 * * * *`, keeping the guard and the unguarded daily `17 2 * * *`. The guard
  reads the newest non-expired `orderly-prod-backup` artifact and
  skips the backup when that artifact is under 50 minutes old. It counts artifacts, never
  runs, because a guard-skipped run concludes success but uploads nothing, so counting runs
  would let the schedule starve itself. With an hourly schedule it almost always decides to
  run; it stays as protection against a slot landing right after a manual backup. Every backup
  run also logs, as its first step, the age of the newest real artifact and the gap since the
  previous successful scheduled run, so a dropped or late slot shows up in the run log. Observed
  under the guard text: scheduled run
  47488366832 (06:19:59Z, head 796ef73) made artifact 15919357782, 213,124 bytes, created
  06:21:28Z, expires 2026-12-12T06:21:27Z (seven days, the retention for scheduled runs), with the guard
  lines "Newest real backup artifact was created 2026-12-05T05:23:59Z (56 minutes ago)" and
  "GUARD DECISION: run the backup". Drill 47489523499 passed on that artifact with a
  13-minute snapshot age. The guard's skip path and the drill's pass-over are observed live too:
  scheduled run 47495480518 (07:43:31Z, head 673e3bf) found a real artifact created 07:42:44Z,
  logged "GUARD DECISION: skip (a real backup is under 50 minutes old)", concluded success in
  5 s and uploaded nothing; drill 47495522700 then logged "Scheduled run 47495480518 succeeded
  with no unexpired backup artifact (guard-skipped or artifact expired)", used artifact
  15919357782 from 47488366832 with an 84-minute snapshot age, and passed every check.
  Update 2026-12-05 05:10Z, pre-guard hourly evidence: scheduled run 47478876976 (04:29:00Z,
  6 minutes after its slot) ran on commit 348ef99, which was the hourly cron with no guard and
  a different retention expression. It succeeded and made artifact 15915048407 (7-day
  retention), and manual drill 47479942323 passed on it with an 11-minute snapshot age. It is
  evidence for the hourly schedule, not for the guard text or its retention.
  Update 2026-12-05 09:30Z: the schedule is hourly again (`23 * * * *`, plus the daily
  `17 2 * * *`). Between the 05:25Z push and 08:36Z, ten 15-minute slots came due and two runs
  fired, so the 15-minute cron bought no extra backups over the hourly one and cost a guard run
  every 15 minutes. The guard, the `guard_test` input and the 7/30-day retention split stay. The
  second real scheduled backup under the guard text is run 47499941506 (08:36:01Z, head
  8f641a6): guard decided to run at 53 minutes of artifact age, artifact 15924042718, 213,125
  bytes, created 08:37:46Z, expires 2026-12-12T08:37:45Z, seven days.
- Daily backup execution: OBSERVED. Run 47471670377, event `schedule`, started
  2026-12-05T03:09:43Z, finished 03:11:24Z, success. The daily slot landed about 52 minutes
  late. Its artifact `orderly-prod-backup` 15911981926 was created 03:11:20Z, 221,650 bytes,
  30-day expiry.
- Weekly restore drill execution: NOT YET OBSERVED AS A SCHEDULED RUN. Its cron
  (`30 4 * * 0`) next falls on Sunday. A manual drill did run: run 47472175691,
  `workflow_dispatch`, started 03:15:03Z, finished 03:15:40Z, success, on commit bc9727bf
  (the 120-minute gate). That proves a manual drill on the current text, not the weekly
  schedule.
- Backup self-test execution: OBSERVED. Run 47471674921, event `push`, 03:09:46Z, success.
- Latest existing artifact: 15911981926 (`orderly-prod-backup`, 221,650 bytes, created
  2026-12-05T03:11:20Z, expires 2027-01-04, the thirty-day daily retention).
- Current artifact age: about 19 minutes at 03:30Z.
- Supabase PITR: UNVERIFIED.
- Supabase Storage recovery: NOT COVERED.

Historical successful runs remain historical evidence and are not proof of current operation.
What is observed as of 06:35Z: the daily run 47471670377 succeeded 03:09:43Z-03:11:24Z; the
hourly run 47469960271 failed on the pre-round-4 text; scheduled run 47488366832 succeeded
06:19:59Z-06:21:30Z under the deployed guard text and made a seven-day artifact; the manual
drill 47489523499 succeeded 06:33:12Z-06:34:10Z on that artifact. Each run id is named so it
can be re-checked.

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

`schema_md5` is a limited column-metadata fingerprint (column names, types, nullability,
defaults, identity and generated properties); it is not a full schema-definition fingerprint
— equal object counts do not prove equal definitions. The full definition
proof is the `prod-schema.sql` diff, which compares the actual definitions of policies,
functions, triggers, and indexes.

An earlier encrypted-backup decryption and restore is separately documented by `restore-drill`
run 47262685417 (commit 6103986, the recorded run time): artifact 15806378103, `sha256sum -c`
OK, decrypted using RESTORE_AGE_KEY, `pg_restore took 0 s`, `DRILL OK`. Its core numbers were taken from a backup made at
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

Steps (from docs/RECOVERY.md, now exercised in part): download the newest artifact, verify its
SHA-256 checksum, decrypt with RESTORE_AGE_KEY, create a new Supabase project, enable
pgcrypto and pg_trgm, `pg_restore --no-owner --exit-on-error`, compare counts and SHA-256 core
checksums, redo the Auth dashboard settings, set new API keys in Vercel, redeploy, `/api/health`,
one login, admin sign-in (the TOTP factor comes back with the dump).

Measured timings: dump 38 s, restore under 1 s for this data size, encrypt under 1 s, artifact
upload 2 s. Measured automated backup/restore workflow duration: approximately 74 seconds.
End-to-end recovery time (RTO): not yet measured. Human steps (new project, auth settings,
Vercel envs) are the real cost and are not timed anywhere.

Still missing for a certified DR position:
1. PITR: unverified (see c). The intended recovery point is the newest successful artifact.
   In practice the schedule is best-effort: the one observed hourly run landed 51 minutes
   late and failed on the old text (run 47469960271, 02:51:24Z), and the 03:23Z and 04:23Z
   slots produced no run at all. The deployed workflow is now the hourly cron with the
   artifact guard plus the unguarded daily cron; no recovery-point number is claimed. If the schedule stops
   entirely, the recovery point falls back to the newest available successful artifact,
   which may be the daily artifact and may be up to 24 hours old. The actual age of a drilled
   snapshot is measured from `snapshot_epoch`, recorded in `backup-metadata.txt` at capture
   time, not from artifact creation time; the restore drill rejects any snapshot older than
   120 minutes, so a green drill proves the selected snapshot was under two hours old when
   the drill ran. The schedule alone does not prove it.
2. Auth dashboard settings are hand-rebuilt from a checklist that lives in a doc, not in the
   backup. No export exists.
3. Vercel and gateway secrets (Brevo SMTP, sealing key, cron secret) are re-entered by hand.
4. No storage coverage (b).
5. Artifacts live 7 days (scheduled runs) or 30 days (daily and manual runs) in the same
   GitHub org as the code; there is no off-site copy.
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
row counts or digests appear in the public workflow logs. It selects the latest scheduled
`db-backup` run: that run must be completed successfully and have an available, non-expired
artifact, or the drill fails — it does not fall back to an older successful run or a manual
artifact. It requires the snapshot to be under 120 minutes old, measured from `snapshot_epoch`
in `backup-metadata.txt`.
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

## g. Backup cadence on the free plan (2026-12-05)

The owner reports that the project's free Supabase plan has no managed backups and no PITR. That is a
plan-level fact and is still not readable from the database, so treat it as owner-stated until the
dashboard or the Management API confirms it. The answer built for it is frequency and proof, not
redundancy:

- `db-backup` fires hourly at minute 23 (`cron: "23 * * * *"`) as well as daily
  (`cron: "17 2 * * *"`). The schedule is best-effort: GitHub delays or drops scheduled
  slots. The scheduled runs pass through a guard job that skips the backup when a real backup
  artifact is under 50 minutes old; with an hourly schedule it almost always decides to run,
  and it stays as protection against a slot landing right after a manual backup. The daily run
  is not guarded and always backs up. The guard can also be exercised by hand: a manual
  dispatch takes a `guard_test` boolean input, default false, so an ordinary manual run
  always backs up.
  Every backup run starts by logging the age of the newest real backup artifact and the gap
  since the previous successful scheduled run, so a dropped or late slot is visible in the run
  log itself. That step never fails the run: if the API cannot be read it says so and continues.
  Both runs do exactly what the daily run already did: one exported repeatable-read snapshot,
  `pg_dump`, SHA-256 checks, age encryption to the owner recipient, upload. Each bundle also
  carries `prod-extensions.txt` (extension inventory), `backup-metadata.txt` (`snapshot_epoch`,
  source event/run/SHA), and `prod-schema.sql` (schema-only dump).
- Retention is per run: artifacts from scheduled runs are kept 7 days (verified by
  artifact 15919357782, created 2026-12-05T06:21:28Z, expires 2026-12-12T06:21:27Z), the
  daily run and any manual run are kept 30 days. Same artifact name; `restore-drill` picks
  the artifact belonging to the newest scheduled run that has one, not simply the newest
  artifact by name.
- The extension comparison is split, because a plain diff can never pass: extensions present
  on both sides must match exactly (name, version, schema); Supabase-managed production-only
  extensions (`pg_stat_statements`, `supabase_vault`, `uuid-ossp`) and the workflow-created
  restore-only `pg_trgm` are recorded as expected environmental differences with a reason. Any
  other one-sided extension fails the run.
- `restore-drill` runs weekly (`cron: "30 4 * * 0"`) and can also be started manually. It
  walks scheduled `db-backup` runs newest first and uses the newest one with an available,
  non-expired artifact. A completed, successful scheduled run with no unexpired artifact is
  passed over: it is either guard-skipped or its artifact has expired. Any other state fails
  the drill: if a scheduled run
  failed, is queued or is in progress, the drill stops with "Latest scheduled backup run did
  not complete successfully" and does not fall back to an older run. A manual artifact cannot
  mask a failed or missing scheduled run. The 120-minute gate is measured from
  `snapshot_epoch` (capture time), not from artifact creation time.
- Both workflows open an issue when they fail, so a missed backup or a failed drill is visible
  without anyone watching the Actions tab.

Cost, estimated from the recorded run durations (guard 3 s, backup job 1 m 25 s, whole scheduled run
1 m 31 s): an hourly schedule is at most 24 scheduled runs a day, all of them real backups now that
the guard almost always decides to run. At roughly 3 billed minutes each that is about 72
runner-minutes a day, and it is free on a public repository. This is an
estimate of the configured schedule, not a measurement of future runs. Observed runs on 2026-12-05
under the guard text: scheduled run 47488366832 succeeded 06:19:59Z-06:21:30Z with the guard
deciding to run, scheduled run 47499941506 succeeded 08:36:01Z-08:37:49Z, and the daily run
47471670377 succeeded 03:09:43Z-03:11:24Z.
Artifact storage at full cadence would be about 24 scheduled copies a day at 0.2 MB kept seven days
(~35 MB) plus 30 daily copies (~7 MB) against the 500 MB free allowance.

What this buys: real backups happen about once an hour when GitHub fires the slots, instead of the daily artifact being up to 24
hours old, and the weekly drill proves the selected snapshot was under two hours old (120-minute
snapshot-age gate measured from `snapshot_epoch`) instead of testing a day-old copy. What it
does not buy yet: the schedule is best-effort and GitHub delays or drops slots, so no
recovery-point number is claimed — each dropped slot stretches the gap by an hour until the
next slot fires.

What it does not buy, and must not be read as: the project is still one database instance with no
replica and no failover, so a regional or instance failure is still an outage until a restore
finishes. RTO: not yet measured (the 74 s is the automated workflow duration only; the human
steps in section d are untimed). Storage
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

So the cadence in section g can run again. The scheduled runs observed since: the daily run
47471670377 succeeded 03:09:43Z-03:11:24Z, and the one hourly run 47469960271 started 02:51:24Z
and failed on the pre-round-4 text. The hourly cron moved to `23 * * * *` in commit ce65bf49 at
03:04Z; as of 03:30Z no run has fired under the new cron, so continuous hourly execution is not
yet established. Update 2026-12-05 04:30Z: the 03:23Z and 04:23Z slots then produced no run at
all. The deployed schedule is the hourly cron `23 * * * *` with the artifact-based guard,
plus the unguarded daily run. Under the guard text, scheduled run
47488366832 (06:19:59Z) made a real backup with a seven-day artifact, run 47499941506 (08:36:01Z)
made another, and drills 47489523499 and 47495522700 passed on them. No recovery-point number is claimed anymore. The exposure that
came with the fix: the workflows, their logs and the
encrypted artifacts are public along with the repository. The workflow prints no secret and
the artifact is age-encrypted, but the logs and the artifact are now readable by anyone.

Owner decision, recorded 2026-12-05 (not a technical finding): the repository, workflows, logs
and artifacts staying public is accepted. The reason is operational: GitHub Actions on the free
plan only runs in a public repository, which is what unblocked the December 4 billing block.
Encryption protects the bundle contents only while the private keys stay safe; table and schema
names and workflow logs are visible by design and are accepted as public. The secondary age
recipient stays always on: its private key is RESTORE_AGE_KEY, held as a GitHub Actions secret
and used by the restore drill, which is the proven recovery path (manual drill run 47472175691
decrypted with it, 03:15:03Z-03:15:40Z). Custody of the private key for the primary recipient
(BACKUP_AGE_RECIPIENT) is NOT proven by any run — recovery is currently proven only via
RESTORE_AGE_KEY, and confirming primary-key custody is an open owner item. Key-access policy:
the two decryption-relevant values live only as GitHub Actions secrets (BACKUP_AGE_RECIPIENT is
the encryption recipient, RESTORE_AGE_KEY is the decryption identity); the private keys
themselves are held by the owner, never in the repository.

## h. Recorded decisions and open items (recorded 2026-12-05)

A. `audit_log.actor_email` is excluded from the per-table checksum by an explicit
   owner-approved privacy policy. The restore drill verifies that `actor_email` is NULL on
   every restored row. Restoration of this field is intentionally not part of the recovery
   contract. Reconsideration requires a separate owner decision.
B. `scripts/backup-core-checks.sql` loads whole tables into memory with `string_agg` before
   hashing. That fails closed if it ever hits a memory limit, but no growth limit or
   chunked/streaming hashing migration has been decided yet.
C. Storage, PITR and a real new-Supabase-project restore plan: not covered and not decided
   (see b, c, d, f). A local PostgreSQL 17 restore does not prove a restore into a new
   Supabase project.
D. Custody of the private key for the primary age recipient (BACKUP_AGE_RECIPIENT): not
   proven by any run. Recovery is currently proven only via RESTORE_AGE_KEY (the secondary
   recipient's private key, held by the drill). Confirming primary-key custody is an owner
   item; see the owner decision in section g.1.
