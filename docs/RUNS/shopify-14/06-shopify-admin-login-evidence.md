Shopify item 14 — Shopify admin login evidence inventory (step 3)
File: docs/RUNS/shopify-14/06-shopify-admin-login-evidence.md
Date: 2026-12-05 16:57:02 EET
Commit: afa8c49a86d9901cae5a744581ea5dac045f9b21
Method: ls docs/evidence/shopify-login-sequence-round4/ and test -f for each cloud-browser-*.png named in docs/evidence/shopify-login-sequence-round4.md and in register shopify[11]. No browser login was re-run in this step.

## In the repo (12 screenshots, docs/evidence/shopify-login-sequence-round4/)
01-shopify-login-page-1645.png
02-google-password-screen-1645.png
03-google-2sv-method-list-1646.png
04-google-authenticator-enrolled-1700.png
05-shopify-admin-after-verified-login-1715.png
06-shopify-logout-menu-1747.png
07-shopify-choose-account-1748.png
08-google-choose-account-1748.png
09-google-identifier-entry-1749.png
10-google-password-masked-1749.png
11-google-2sv-challenge-enforced-1749.png
12-google-reauth-2sv-enforced-1753.png

## NOT in the repo (named in the evidence .md / register, absent from a fresh clone)
MISSING: cloud-browser-20261203-193926.png
MISSING: cloud-browser-20261203-194620.png
MISSING: cloud-browser-20261203-194910.png
MISSING: cloud-browser-20261203-195115.png
MISSING: cloud-browser-20261203-200222.png
MISSING: cloud-browser-20261203-200302.png
MISSING: cloud-browser-20261203-201247.png
MISSING: cloud-browser-20261205-000544.png

## What is not runnable here, and why
- A fresh Shopify admin login re-run (A7, register shopify[11]: saved-session
  entry 5-12 02:05, screenshot cloud-browser-20261205-000544.png) was not
  attempted in step 3: it is a browser login through Google SSO with a
  second factor, and a fresh run can demand an owner SMS/TOTP challenge.
  Re-running it needs the owner (or an explicit browser-task go-ahead
  with the second factor available), and its screenshots would still need
  to be committed as files to count as reviewer evidence.
- Real Orderly-admin login, authenticator enrollment, admin pages with
  real data, and audit-log entries from real actions (A6,
  docs/admin-evidence.txt §5) are owner-only by that file's own words
  and were not attempted.

## Round 3 — the 8 screenshots: searched, not available, not acceptance criteria
Searched 2026-12-05 17:29 EET: `find /home/hatch -name "cloud-browser-*.png"`
and `find /tmp -name "cloud-browser-*.png"` — no file with any of the 8
names above exists anywhere on this machine, and none of them was ever
committed to the repo (a fresh clone at cdbb7f33 contains only the 12
descriptive PNGs listed above). So the 8 named screenshots are NOT
available, and no copy can be attached.
They are also NOT part of item 14's acceptance criteria: item 14 is
about the admin acceptance test's raw logs and the CI snapshots (files
01–05, 07–10). The Shopify admin login screenshots belong to the
historical record of register row shopify[11] (closed by the owner's
order on 5-12); their absence does not block item 14. The register rows
shopify[11] and shopify[13] were corrected to say the same.
