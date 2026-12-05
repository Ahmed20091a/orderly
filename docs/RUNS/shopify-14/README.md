# Shopify item 14 — reviewer evidence index

Status: **OPEN**. Register row: `shopify[13]` in `docs/PROBLEM-REGISTER.json`
("أدلة المراجعين: اختبار قبول الأدمن وCI الأخضر موصوفين من غير لوجات خام").
Fresh register checked 2026-12-05 16:06 EET; repo tip at creation: `96de6d2`.
Item 13 is closed (100/100) and is NOT touched by this item.

## The problem, precisely

A reviewer reading the register sees descriptions of results, not the raw
output that proves them. The raw logs are (per the register row) "saved in
the packs with us" but are not available to the reviewer himself. ChatGPT's
reservation was on Shopify item 11.

This directory is the fix: every claimed result gets a raw-log file here,
with the command, date, commit, exit code and verbatim output — no
summary alone. Exception: CI results get a GitHub API snapshot instead
of a runner log, because the Jobs API returns no step stdout/stderr and
no runner log could be attached (see the step-4 section and files
07/08/10 — they say so explicitly). This README (step 2) is only the
index. The log files themselves are steps 3–4 and are NOT in this commit yet.

## File convention (every evidence file must follow it)

Header, then verbatim raw output, nothing paraphrased as a substitute:

```
Command: <exact command as run>
Date: <YYYY-MM-DD HH:MM EET>
Commit: <full or short hash of the code under test>
Environment: <local embedded PG 19 as pgtest / CI run id / live, as applicable>
Exit code: <exact exit code returned>
Assertions: <count as printed, e.g. 70/70>
Verdict line: <injection / acceptance verdict line as printed, or "(none)">
--- raw output below ---
<verbatim console / psql / CI output>
```

Secrets rule (learned in item 13, round 6): no passwords, codes, TOTP
secrets, tokens, private keys, or database URLs carrying a password in
any log. Redact before committing and run the repo secrets check
(`node scripts/oex check-secrets --all`); a redacted file must say
what was redacted, exactly where. Do not write an example database URL
with credentials anywhere in this directory — the scanner flags that
pattern even as an example (this README itself failed CI run
47532547498 on commit afa8c49 for exactly that; see
07-ci-exchange-checks-47532547498.txt, fixed in the next commit).

Scope: no app code, no migrations, no `package.json`, no workflows,
no item-13 files. Only evidence files under this directory (and, in
step 5, the register rows that point at them).

## 1. Missing evidence — inventory (step 1)

Checked against the fresh register (2026-12-05 16:06 EET) and the
repo at `96de6d2`. "Missing" means: no raw-log file in the repo.

### A. Admin acceptance test — there is no single test by that name

The phrase covers at least six different things, and none of them
has a raw log in the repo. That ambiguity is part of the gap.

| # | Claimed result (source) | Raw log in repo? |
|---|---|---|
| A1 | `npm run test:admin` (`scripts/admin-mfa-check.mjs`) — "70/70" (`docs/admin-evidence.txt` §4) | MISSING — no log file |
| A2 | `npm run test:aal1-matrix` (`scripts/aal1-matrix-check.mjs`) — "13 checks" (`docs/admin-mfa.md`) | MISSING — no log file |
| A3 | `npm run test:admin-gate-reverse` (`scripts/admin-gate-reverse-check.mjs`) — "37/37 locally" (item-13 round-6 memory). CI failed on this same check on `d4143348`/`e9f7ef32` and was fixed by `f6bf9a83` — local-vs-CI is exactly why a raw log matters | MISSING — no log file |
| A4 | `npm run test:admin-totp-signin` (`scripts/admin-totp-signin-check.mjs`, wired into `test:db`) | MISSING — no log file |
| A5 | `scripts/live-admin-denied-check.mjs` — live DB, rolled back, non-admin + anonymous refused by every admin function. `docs/admin-evidence.txt` §4 says output is `live-admin-denied-output.txt` | MISSING — that output file is NOT in the repo (searched, fresh clone) |
| A6 | Real admin login, authenticator enrollment, admin pages with real data, audit-log entries from real actions — `docs/admin-evidence.txt` §5: "Not tested (needs the owner)" | MISSING and NOT RUNNABLE by Muse — owner-only |
| A7 | Shopify admin login, `shopify[11]` — saved session 5-12 02:05, "screenshot saved `cloud-browser-20261205-000544.png`" | MISSING as a file — that PNG is NOT in the repo |

### B. CI green — run numbers only, no snapshot

| # | Claimed result (source) | Raw log in repo? |
|---|---|---|
| B1 | `exchange-checks` workflow (`.github/workflows/exchange-checks.yml`, jobs: `secrets`, `tests`, `database-security`) — register `shopify[12]` cites runs `47514254262` (on `352db4f`), `47526280564` (on `f6bf9a83`), `47527563552` (on `31f9572f`) by number only | MISSING — no CI snapshot file (run id, commit, jobs + results) in the repo |
| B2 | Item-11.3 fixes, commit `38ff920` — no CI run number is cited at all in the `item11` section | MISSING — no run id, no snapshot |

### C. Item 11 — the same description-only pattern

| # | Claimed result (source) | Raw log in repo? |
|---|---|---|
| C1 | `item11[0–9]` (11.3-1 … 11.3-10), commit `38ff920` / migration `0139` — counts only ("65/65 × 10", "7 bad inputs rejected live", "token 32 hex", …) | MISSING — no raw `test:db` / psql log file |
| C2 | `item11[10–13]` (F-1 … F-4), commits `3e4718b`, `ca8186a` + `3e57324`, `6c13dfc` — counts only ("3 tests", "6 tests", "4 race tests", "0 skeleton live") | MISSING — no raw log file |
| C3 | `shopify[10]` read_customers — order #1290 "live pull, buyer name + phone" described | MISSING — no raw psql / API log |
| C4 | `shopify[11]` — see A7 above | MISSING as a file |

### D. Already present — control, do NOT re-create

| # | What exists on main at `96de6d2` |
|---|---|
| D1 | Item-13 raw logs: `docs/RUNS/shopify-13-round5.log` (302 lines), `docs/RUNS/shopify-13-round6.log` (98 lines) — the pattern this directory follows |
| D2 | Descriptions (not raw logs): `docs/admin-evidence.txt`, `docs/admin-mfa.md`, `docs/evidence/shopify-login-sequence-round4.md` + its 12 PNGs in `docs/evidence/shopify-login-sequence-round4/` (screenshots 01–12 ARE in the repo). The `cloud-browser-*.png` files that .md also names (`20261203-193926`, `194620`, `194910`, `195115`, `200222`, `200302`, `201247`, `20261205-000544`) are NOT in the repo |

## 2. Files to be added here (steps 3–4, not in this commit)

Planned names only — exact commands are confirmed when each run is
made, not asserted in advance:

- `01-admin-mfa.log` — A1, `npm run test:admin`
- `02-aal1-matrix.log` — A2, `npm run test:aal1-matrix`
- `03-admin-gate-reverse.log` — A3, `npm run test:admin-gate-reverse`
- `04-admin-totp-signin.log` — A4, `npm run test:admin-totp-signin`
- `05-live-admin-denied.log` — A5, or `05-live-admin-denied-NOT-RUNNABLE.md` stating exactly what blocks it (needs `DB_PASSWORD_FILE` / live prod DB)
- `06-shopify-admin-login-evidence.md` — A7/C4: inventory of which screenshots exist in the repo and which `cloud-browser-*.png` files are still missing
- `07-ci-exchange-checks-<run-id>.txt` — B1: GitHub API snapshot (run id, commit, jobs + step results). NOT runner output: the Jobs API returns no step stdout/stderr, and no runner log is attached (see files 07/08/10). Do not cite these files as "raw CI logs".
- `item11/` — C1/C2/C3: the 11.3 raw logs (supersedes the planned
  `08-item11-11.3.log` / `09-item11-read-customers.log` names). See
  `item11/README.md` for the row-by-row index. The live-only parts
  (11.3-3 live, 11.3-8 live, shopify[10] live pull) are in
  `item11/06-live-only-NOT-RUNNABLE.md`, not claimed as run.

Step 5 (register linkage) is separate: `shopify[13]` (item 14) — and
`item11` rows if that is the right place — will cite these file
paths instead of leaving the description alone. The register is
NOT edited in this commit.

## What this commit contains

Only this README (step 2). No test was run, no log was written,
no register row was changed, no code / migration / `package.json` /
workflow was touched. Item 14 stays OPEN until reviewers score 100/100.

## Step 3 results (added after this README was first published)

Raw logs ran 2026-12-05 16:54–16:57 EET on commit afa8c49 (see files
01–06). Two claimed counts were wrong and the raw logs correct them:

- A2 `test:aal1-matrix`: docs/admin-mfa.md says "13 checks" — the run
  actually printed 19/19, exit 0.
- A3 `test:admin-gate-reverse`: claimed "37/37 locally" — the run
  actually printed 38/38, exit 0 (the suite grew by the f6bf9a83
  justification check).
- A1 `test:admin`: 70/70, exit 0, as claimed. A4
  `test:admin-totp-signin`: 10/10, exit 0.
- A5 live-admin-denied: NOT RUNNABLE (no DB_PASSWORD_FILE; literal
  error in 05-live-admin-denied-NOT-RUNNABLE.md). A6 real admin login /
  enrollment: owner-only. A7 Shopify admin screenshots: 8 named
  cloud-browser PNGs missing from the repo (see 06 file). Round 3:
  searched the whole machine — not available anywhere, never committed,
  and NOT part of item 14's acceptance criteria (see 06).

## Step 4 — CI snapshot

- `07-ci-exchange-checks-47532547498.txt`: run for commit afa8c49
  (this README's first publish). Conclusion: FAILURE — the `secrets`
  job failed on this README's example database URL with credentials
  (see the secrets rule above); `tests` and `database-security` jobs
  both succeeded. The fix (removing that example) is in the next
  commit, whose run is snapshotted in
  `08-ci-exchange-checks-47533557571.txt` (run for commit 293d56b9,
  conclusion success, all 3 jobs green).
- `10-ci-exchange-checks-47533911006.txt`: run for commit 8e3cc3d,
  conclusion success, all 3 jobs green. Full API record of the run,
  not a summary — but still an API snapshot, not runner output.
- `11-ci-exchange-checks-47537151011.txt`: run for commit d43387a5,
  conclusion success, all 3 jobs green. Same format as 08/10.
- `12-ci-exchange-checks-47537868325.txt`: run for commit 524f31ce,
  conclusion success, all 3 jobs green. Same format as 08/10.
- What the CI files are (round 3): files 07, 08 and 10 are GitHub REST
  API snapshots (run object + jobs list: job/step names, conclusions,
  timestamps). The Jobs API does not return step stdout/stderr, and the
  log-download endpoint returns 403 without authentication while the
  GitHub connector exposes no job-log download tool, so no runner log
  is attached to any of them. Do not cite them as "raw CI logs".

## Round 2 (reviewer round 1: 68/100, NOT APPROVED)

- Item-11 evidence added in `item11/` (see its README): concurrency
  65/65, platform 34/34, seller-pending 77/77, pull-sync vitest 34
  tests, marketplace vitest 29 tests — all exit 0 on commit 8e3cc3d.
  Correction: the register's "65/65 × 10" is not in the raw log
  (65/65 once). Live-only sub-items are named as missing in
  `item11/06-live-only-NOT-RUNNABLE.md`.
- Files 07 and 08 verified complete: their embedded jobs JSON was
  compared against fresh GitHub API responses and matched exactly
  (07: 3 jobs, secrets failure; 08: 3 jobs, all success). The
  "truncated" copy the reviewer received was cut in the sending, not
  in these repo files.
- File 09 was rewritten to tie its file count to a commit (see 09).

## Round 3 (reviewer round 2: 78/100, NOT APPROVED)

- 07/08/10: stated explicitly in each file that they are API snapshots,
  not runner output (Jobs API returns no stdout/stderr; log download
  returns 403 without auth; no connector tool downloads job logs), and
  every "raw CI logs" description of them was removed.
- 09 rewritten again: `git rev-parse HEAD` and `git status --short`
  recorded before EACH run, and the old 689/690 difference explained
  (the 09 file itself was written between the two old runs — see 09).
- 01–04, 05 and item11/01–05: Command lines now show the exact runuser
  invocation as user pgtest plus the wrapper script name; the redaction
  phrase was corrected (nothing was redacted: 0 occurrences).
- 06: the 8 screenshots were searched for on the whole machine — not
  available anywhere, never committed — and stated as NOT part of item
  14's acceptance criteria; the register rows shopify[11] and
  shopify[13] say the same.

## Round 4 (reviewer round 3: 93/100, NOT APPROVED)

- 09 only: the round-3 reconciliation was wrong (694 + 8 + 5 = 707,
  not 699). The 8 round-2 evidence files were double-counted: they are
  inside the 694 tracked files since commit cdbb7f33. Correct equation,
  verified live: 699 scanned = 694 tracked at HEAD + 5 untracked
  gitignored generated reports (named in 09). .git, node_modules and
  .tmp are exclusions, not addends.

## Round 5 (reviewer round 4: 97/100, APPROVED — closure still needs 100)

- Files 11 and 12: complete API snapshots of runs 47537151011 (commit
  d43387a5) and 47537868325 (commit 524f31ce), both success, all 3 jobs
  green, same format as 08/10 (run object + jobs list, full SHA).
- 09: a round-5 addendum with the literal commands and outputs behind
  the round-4 numbers — `git ls-files | wc -l` → 694, the on-disk
  find count → 699, and the set difference → the 5 reports — captured
  on the clean tree at 524f31ce before files 11/12 were created.

## Closure (reviewer: 100/100 APPROVED on commit 4d5adf1a)

- Score progression: 68 → 78 → 93 → 97 → 100. CI on the closing
  commit is success, all 3 jobs green. Item 14 is closed (status
  `fixed`) in the Problem Register.
- Evidence: files 01–12 in this directory, plus `item11/` (01–06 +
  README). Key commits: afa8c49, 293d56b9, 8e3cc3d, cdbb7f33,
  d43387a5, 524f31ce, 4d5adf1a.
- Not runnable, stated explicitly and never claimed as passed: the
  live admin-denied check (no DB_PASSWORD_FILE), a real admin login /
  authenticator enrollment (owner-only), and the 8 Shopify admin
  screenshots (not available anywhere; not part of the acceptance
  criteria).
