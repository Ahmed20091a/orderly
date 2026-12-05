# Item 11 — raw evidence index (Shopify item 14, round 2)

Register: section `item11` ("البند 11: مراجعة الجولة 11.3 (أُغلق)"), 14 rows,
plus `shopify[10]` (read_customers) and `shopify[11]` (Shopify admin
login). Before this round every row cited only a commit hash and a count
("65/65 × 10", "7 bad inputs", "3 tests", …) — no raw log file. This
directory fixes that for the locally runnable checks; the live-only ones
are named as missing in 06-live-only-NOT-RUNNABLE.md, not claimed.

Runs: 2026-12-05 EET, commit 8e3cc3de87ce3ca17a497f6a3e06f8df370fcf00, local embedded PostgreSQL as
user pgtest (see each log file's header for its exact command, date and
exit code). No app code, migration, package.json or workflow was changed
to produce these logs.

## Row → evidence file
- 11.3-1 (capture_lead on suspended seller): 03-seller-pending.log
- 11.3-2 (seller-state races, SELECT FOR UPDATE): 01-concurrency.log
  — 65/65, exit 0, a single run. Correction to the register: the
  register's "65/65 × 10" does NOT appear in this raw log; the suite
  printed 65/65 once. (The "× 10" may have meant ten repetitions of an
  earlier run, but no such repetition is in this file — do not cite it.)
- 11.3-3 (save_platform_pull host validation): 02-platform.log for the
  local check; the "live" rejection is live-only (see 06 file)
- 11.3-4 (JSON checks): 02-platform.log / 03-seller-pending.log
  (whichever suite prints them — read the raw logs, not this index)
- 11.3-5 (ILIKE escaping in product search): 02-platform.log
- 11.3-6 (capture_lead silent quantity trim): 03-seller-pending.log
- 11.3-7 (NULL checks in platform data): 02-platform.log
- 11.3-8 (EXECUTE privileges): live-only (see 06 file)
- 11.3-9 (read-function tests): 04-pull-sync.log
- 11.3-10 (seller-state transition assumptions): policy documented, no
  test run claims a log; see the register row itself
- F-1 (/stores skeleton): 05-marketplace-F1-F4.log (code); live
  observation is live-only (see 06 file)
- F-2 (false empty-stores message): 05-marketplace-F1-F4.log
- F-3 (15s timer not cleared): 05-marketplace-F1-F4.log
  (src/tests/with-timeout.test.ts)
- F-4 (stale search response overwrites newest):
  05-marketplace-F1-F4.log (src/tests/latest-wins.test.ts)
- shopify[10] read_customers (order #1290 live pull): live-only (06 file)
- shopify[11] Shopify admin login: docs/RUNS/shopify-14/06-shopify-admin-login-evidence.md

## Counts as printed in the raw logs (2026-12-05 17:16–17:17 EET, all exit 0)
- 01-concurrency.log: [concurrency] 65/65 checks passed
- 02-platform.log: [platform] 34/34 checks passed
- 03-seller-pending.log: [seller-pending] 77/77 checks passed
- 04-pull-sync.log: vitest, 3 test files passed, 34 tests passed
- 05-marketplace-F1-F4.log: vitest, 5 test files passed, 29 tests passed
  (covers with-timeout.test.ts, latest-wins.test.ts,
  marketplace-data.test.ts, marketplace-state.test.ts, demo-store.test.ts)

## If a log file says something different from the register
The raw log wins. Two examples from step 3 already: the register/docs
said aal1-matrix was "13 checks" (raw log: 19/19) and admin-gate-reverse
"37/37" (raw log: 38/38). Read the counts in the log files.
