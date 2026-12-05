Shopify item 14 — item 11 evidence (round 2): NOT RUNNABLE locally
File: docs/RUNS/shopify-14/item11/06-live-only-NOT-RUNNABLE.md
Date: 2026-12-05 17:17:43 EET
Commit: 8e3cc3de87ce3ca17a497f6a3e06f8df370fcf00
Method: no command was run for these sub-items. Each one below needs live
production data or a live store, which a local embedded-Postgres run
cannot provide. Nothing here is claimed as run.

## Not runnable, and why
- 11.3-3 (save_platform_pull accepts any host): the register says "7 bad
  inputs rejected live". Rejecting them live needs the live platform-pull
  path against the production database; the local regex check is covered
  by 02-platform.log, but the "live" part cannot be re-run locally.
- 11.3-8 (EXECUTE privileges): "verified live: owner + service_role
  only, no PUBLIC". That is a live production ACL query; it cannot be
  re-run from the local test database.
- shopify[10] read_customers: order #1290 "live pull, buyer name +
  phone" on the payments test store. Re-running it needs the live
  Shopify token and store; not attempted here.
- F-1 (page /stores stays on skeleton): "live: 0 skeleton on 1920 and
  390". The code fix is covered by 05-marketplace-F1-F4.log; the live
  observation itself needs the deployed site and a browser, not a local
  test run.
- F-2 (false 'no stores' message on load failure): the "6 tests" are in
  05-marketplace-F1-F4.log; any live observation of it is likewise not
  re-runnable locally.
- Real Shopify admin login (shopify[11]) is covered separately by
  docs/RUNS/shopify-14/06-shopify-admin-login-evidence.md (8 named
  screenshots missing from the repo; a fresh login needs the owner).

What would make these runnable: the owner (or a reviewer with live
access) running the live queries/pulls and committing their raw psql /
API output as files here, with command, date and exit code, under the
same convention as the other files.
