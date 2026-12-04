# Restore drill: real backup, owner key

State on 2026-12-04: every day the db-backup workflow dumps production, restores that dump into a clean Postgres 17 and compares counts (scripts/backup-checks.sql), then encrypts it with the owner's age public key. That whole chain is proven. The one link never run is: the owner's private key opening a real artifact. This drill runs that link and the restore again from the encrypted file.

## What was checked without the key (2026-12-04)
- Latest scheduled run 47261429863 (02:17 UTC cron, started 03:44 UTC) succeeded in 74 s: dump 38 s, restore and compare under 1 s, encrypt under 1 s, artifact upload 2 s. Artifact 15807695978, 589,121 bytes, kept until 2027-01-03.
- The scheduled run of 2026-12-03 failed on a harness bug (it treated the harmless "schema public already exists" line as an error); fixed since, and the next three runs passed.
- The throwaway-key self-test (backup-selftest, weekly) proves encrypt, wrong-key refusal, decrypt and restore with synthetic data.
- The restore drill workflow `restore-drill.yml` is in the repo, manual only, and stops at its first step until the secret exists.

## Steps with the key (about 3 minutes of runner time, 10 minutes of owner time)
1. Owner: GitHub, repo Ahmed20091a/orderly, Settings, Secrets and variables, Actions, New repository secret `RESTORE_AGE_KEY` = the age private key (the line starting AGE-SECRET-KEY-). The secret is write-only in the UI and masked in logs.
2. Run Actions, restore-drill, Run workflow. Expected timings from the daily run: container 20 s, tools install 10 s, download 2 s, decrypt under 1 s, restore under 5 s.
3. Pass looks like: `sha256sum` OK, `pg_restore took N s`, the counts diff is empty, line `DRILL OK`, plus auth.users and mfa_factors counts (admin TOTP factor must be 1 or more).
4. Delete the `RESTORE_AGE_KEY` secret right after the run.
Alternative without any secret: the owner downloads the artifact and runs `age -d -i key.txt -o prod.dump orderly-prod-*.dump.age`, then `sha256sum -c` on the .sha256 file. That proves the key; the restore half is already proven daily.
