Shopify item 14 — admin acceptance evidence (step 3): NOT RUNNABLE
File: docs/RUNS/shopify-14/05-live-admin-denied-NOT-RUNNABLE.md
Command attempted (the exact command — as user pgtest via runuser, DB_PASSWORD_FILE unset):
  runuser -u pgtest -- env HOME=/home/pgtest TMPDIR=/home/hatch/workspace/orderly-item14/.tmp PATH="$PATH" bash -c "cd '/home/hatch/workspace/orderly-item14' && node scripts/live-admin-denied-check.mjs" > /tmp/shopify14-raw-live-admin-denied.txt 2>&1
Wrapper: /tmp/shopify14-run-tests.sh (run as root; live-admin-denied block, after the four run_one calls)
Header correction (round 3, 2026-12-05): the Command line above replaces the short form, which did not show the runuser invocation. The literal error below is unchanged.
Date: 2026-12-05 16:57:02 EET to 2026-12-05 16:57:02 EET
Commit: afa8c49a86d9901cae5a744581ea5dac045f9b21
Environment: local run, work copy /home/hatch/workspace/orderly-item14
Exit code: 1

## What was attempted
The script's first lines build a pg.Client whose password is read with
fs.readFileSync(process.env.DB_PASSWORD_FILE, 'utf8') — before any
connection is opened. It was run with DB_PASSWORD_FILE unset, so it
fails at that read. No live connection was attempted and no live
database was touched.

## Literal error (verbatim output)
```
node:fs:481
      path = getValidatedPath(path);
             ^

TypeError [ERR_INVALID_ARG_TYPE]: The "path" argument must be of type string or an instance of Buffer or URL. Received undefined
    at Object.readFileSync (node:fs:481:14)
    at file:///home/hatch/workspace/orderly-item14/scripts/live-admin-denied-check.mjs:5:204
    at ModuleJob.run (node:internal/modules/esm/module_job:561:25)
    at async node:internal/modules/esm/loader:647:26
    at async asyncRunEntryPointWithESMLoader (node:internal/modules/run_main:101:5) {
  code: 'ERR_INVALID_ARG_TYPE'
}

Node.js v24.22.1
```

## What is not runnable, and why
- The live denied check itself (every admin function refusing a
  signed-in non-admin merchant and an anonymous caller on the LIVE
  database, rolled back) cannot run without a DB_PASSWORD_FILE
  pointing at a file holding the live production database password.
- Muse does not have that file and must not search for it, guess it,
  or ask for the password in chat. The owner must supply the file
  (or run the script himself) for this check to produce a raw log.
- The claimed output file live-admin-denied-output.txt (named in
  docs/admin-evidence.txt §4) is not in the repo; no earlier raw
  output exists to attach instead.
