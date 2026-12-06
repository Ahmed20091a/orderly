# Vault rotation and recovery plan (الأمان 14)

Written 2026-12-06 as the review half of board item الأمان 14: separate password storage from the
TOTP secrets, and write the rotation and recovery plan so one compromise does not hand over both.
**This file started as the plan, before anything ran.** Since 2026-12-06 the separation clears and one
rotation have been executed; sections 2 and 4 record exactly what ran, by whom and how it was verified.
Steps marked OWNER still need Ahmed himself. No secret value appears in this file, and none may ever be
added.

## 1. What the vault holds (inventory, live listing 2026-12-06 02:46 EET)

- 93 entries at the 02:46 read, every one of them site-limited: a fill on any site not on the entry
  types nothing and asks the owner instead. Values are write-only. Listing returns names and which
  subfields exist, never values.
- The live listing at 03:18 returned 90. Between then and 05:03 one entry was deleted on the owner's
  word (the Google backup-codes entry, section 2), and the 05:03 read returned 89 with zero entries
  carrying a TOTP seed. The 06:00 read returns 90 again: the same night a separate entry, "GitHub
  Recovery Codes", was created for the 16 codes issued when GitHub two-factor was turned on (section
  4), so the count is back to 90 by a different composition and still zero entries carry a TOTP seed.
- The 93-to-90 difference between the 02:46 and 03:18 reads stays unexplained, permanently and by
  choice: the vault keeps no creation or deletion log, so nothing recorded between those two reads
  can be reconstructed from the outside, and inventing an explanation would be worse than the gap.
  What is known is recorded above: no entry was deleted by this work before 05:03 (two subfields were
  cleared and one entry was created), so the three-entry difference happened outside what this item
  touched. It is an open documentation gap, not a hidden step.
- At the 02:46 read exactly two entries carried a TOTP seed next to a password. Both were cleared the
  same night, so the vault now holds no authenticator seed at all:

  | Entry | Site | Was | Now |
  | --- | --- | --- | --- |
  | Orderly Google (orderlyeg.app@gmail.com) | google.com | username, password, totp (live seed from the 2026-12-03 17:00 enrollment) | username, password. Seed cleared 2026-12-06, lives only on Ahmed's phone |
  | Orderly admin login | orderly-eg.vercel.app | username, password, totp (an out-of-sync copy that codes were refused from) | username, password. Dead copy cleared 2026-12-06 |

- Everything else is password-only, or a token stored as a login entry.
- The larger exposure is not the TOTP pair. The same vault holds the platform credentials for the
  whole stack: the database password for the `postgres` role (the owner credential), GitHub token,
  Vercel token, CRON_SECRET,
  GATEWAY_SEAL_KEY, ADMIN_CODE_PEPPER, the Paymob keys and the Brevo SMTP credentials. A vault
  compromise is already full control of Orderly whether or not TOTP is split. Splitting TOTP still
  matters, because it stops a leaked second factor from travelling with the password, but it is not
  the main exposure and this plan does not pretend otherwise.

## 2. Separating the TOTP seeds from the passwords

What the vault can actually do: a login entry holds username, password and totp; entries can be
created, updated and deleted; an empty string clears a subfield; a stored seed can never be read
back, so a seed can only ever be re-entered from a fresh enrollment.

- **Option A, codes live only on the owner's device (recommended).** The vault keeps passwords; the
  authenticator seeds exist only in Ahmed's authenticator app. Execution is two single-field clears:
  the stale totp on the admin entry, and the totp on the Google entry once Ahmed confirms his phone
  holds the live seed. Cost, stated plainly: the agent can no longer complete an MFA sign-in
  unattended. Google Cloud console work, and the blocked live-approval test (register, الأمان), then
  need a code from Ahmed at that moment. Gmail SMTP is unaffected, it uses the app password.
- **Option B, a second store.** Seeds in 1Password, passwords in the vault. 1Password is not
  connected today (`vault onepassword-logins` returns not_connected, no grants), so this needs the
  owner to connect it and approve logins, grants expire every 30 days, and 1Password fills sign-in
  forms but cannot hand the agent a derived code, so unattended MFA is lost anyway. Same cost as A
  plus a dependency. Only worth it if Ahmed already uses 1Password.
- **Option C, no split.** Keep both in the vault and rely on rotation, the log and break-glass. This
  is an accepted-risk answer and must be recorded as accepted risk, never as fixed.

Recommended: A for the two entries, plus the rotation and recovery sections below for the rest.

### Decision state

Both clears are done, on 2026-12-06 at 03:15, after Ahmed confirmed the authenticator on his
phone already holds the live seed for orderlyeg.app@gmail.com:

1. The Google entry's totp field is cleared. His phone is now the only holder of that seed, so
   unattended MFA for that account is gone by design: a sign-in needs his code, a tap on the Google
   prompt on his phone, or a backup code.
2. The admin entry's dead seed is cleared too; the working factor there already lived on his phone.
3. No entry in the vault carries a totp any more, verified against the live listing at 03:15.
4. The Google backup-codes entry is **deleted from the vault**, on Ahmed's instruction at 04:24 on
   2026-12-06: 10 codes were created on 2026-12-05, none used, and he wrote them on paper himself. A
   vault login entry holding those codes next to the account password was exactly the co-location
   the reviewer objected to, so removing it is part of the split rather than housekeeping. The paper
   copy is now the only copy, which is his word and cannot be verified from here.

## 3. Rotation schedule

Rules that apply to every row:

- One window. Rotate, update every consumer, deploy, verify, then revoke the old value. A half-landed
  rotation is an outage or a silent fallback to the old secret.
- Order inside the window: provider -> Vercel env -> redeploy -> `/api/health` 200 -> GitHub secret
  (where used) -> vault last. A row whose value lives only in the vault and a GitHub secret skips
  the Vercel env and redeploy steps entirely. The vault is write-only, so a value lost before it is
  saved means another rotation.
- Record the rotation in section 4 in the same commit as the change.
- Anything that needs the owner's console session or his MFA code waits for him.

| Credential | Where it lives | Cadence | Must change in the same window | Verified by |
| --- | --- | --- | --- | --- |
| Database password for the `postgres` role (the same credential the Supabase dashboard reset issues, also called the owner password) | vault, GitHub secret `BACKUP_DB_URL` | 180 days, or on any suspicion | GitHub secret `BACKUP_DB_URL`, vault, docs/RECOVERY.md note (no Vercel env value to change, no redeploy) | `psql` connect as postgres, one successful db-backup run |
| GitHub token held in the vault (used for pushes and API reads) | vault | 90 days | any script using it, vault | `git push` and one workflow read on the new token |
| GitHub OAuth grant: the Instinct app's authorization on the account (not a token in the vault) | on the account | no rotation; revoking means re-authorizing the app | nothing to update, the owner re-authorizes | the app reads the repo after re-authorization. Revoked 2026-12-06 06:51 (section 4); re-authorizing is the owner's call, and the account keeps two-factor |
| Vercel deploy token | vault | 90 days | vault | one deployment read through the API |
| CRON_SECRET | vault, Vercel env | 90 days | Vercel env, the cron caller, vault, redeploy | scheduled job returns 200, not 401 |
| GATEWAY_SEAL_KEY | vault, Vercel env | 90 days | reseal of stored gateway secrets, Vercel env, vault, redeploy | one gateway read through the resealed key |
| ADMIN_CODE_PEPPER | vault, Vercel env | 180 days | Vercel env, vault, redeploy | admin emailed-code sign-in succeeds |
| Google app password (SMTP) | vault, Vercel env | 180 days | Vercel env, vault, redeploy | a test signup code arrives |
| Paymob keys | vault, Vercel env | on compromise only | Vercel env, vault, redeploy | sandbox payment path |
| Supabase account password (dashboard sign-in, ahmedahmed2009ar@gmail.com) | vault | 365 days, or on compromise | vault | next dashboard sign-in succeeds |
| Third-party logins (Shopify, Brevo, TikTok, and the rest) | vault | 365 days, or on compromise | vault | next sign-in succeeds |
| Supabase anon key + service role key | Vercel env (`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) | 180 days, or on any suspicion | Supabase API settings, then both Vercel envs, redeploy, and any local tooling that uses them | `/api/health` 200, one authenticated page, one admin action |
| Brevo SMTP password (`SMTP_PASS`) | Vercel env (production only) | 180 days | Brevo dashboard, then Vercel env, redeploy | a test signup code arrives |
| `RATE_LIMIT_SALT` | Vercel env, production and preview | 180 days | Vercel env both targets, redeploy | a rate-limited route still returns 429 at the limit |
| VAPID keys (`VAPID_PRIVATE_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`) | Vercel env | 365 days, or if the private key leaks | regenerate the pair, both envs, redeploy; every existing push subscription dies and users re-subscribe | a new push subscription receives one test notification |
| Shopify Admin API tokens (dev store, seed app, PII store) | vault | 180 days | Shopify admin, then vault | one Admin API read per store |
| Telegram bot token (codera bot) | vault | on compromise only | BotFather, then vault | the bot answers one command |
| Gemini API key | vault | 180 days | AI Studio, then vault | one API call succeeds |

Copy-link rule: a rotated value is write-only, so the one-time copy link the vault issues is the
owner's only view of it, valid 7 days or until the next change. If nobody opens it in time the value is
unreachable and the only recovery is to rotate again. Treat an unopened link as a second rotation
pending, and never record a rotation as finished on the strength of the link alone.

The production env names were audited on 2026-12-06 through the Vercel API, names only, no values:
`ADMIN_CODE_PEPPER`, `CRON_SECRET`, `GATEWAY_SEAL_KEY`, `RATE_LIMIT_SALT`,
`SUPABASE_SERVICE_ROLE_KEY`, `SMTP_PASS`, `VAPID_PRIVATE_KEY`, plus the public URL and key names. Two
facts from that read worth keeping: `ADMIN_BOOTSTRAP_TOKEN` is not present in production, which is
correct because it exists only to create the first admin, and `SMTP_*` is set for production only, so a
preview deployment cannot send mail.

Note added 2026-12-06: the database password is consumed by the GitHub secret `BACKUP_DB_URL`
alone. The deployed app reaches Supabase through the API keys, and no app code reads a Postgres URL,
so rotating the database password needs the vault and `BACKUP_DB_URL`, not a Vercel env change or a
redeploy. `/api/health` stayed 200 through the 2026-12-06 rotation.

## 4. Rotation log

Dates and facts only. No values, no partial values.

| Date | Credential | By | Verification | Evidence |
| --- | --- | --- | --- | --- |
| 2026-12-03 16:50 | GATEWAY_SEAL_KEY (fresh 64-char value) | agent, owner-approved | production env plus vault synced | docs/evidence/vault-controls-round3.md |
| 2026-12-03 17:05 | test seller 3 password | agent | sign-in with the new value | docs/evidence/vault-controls-round3.md |
| 2026-12-03 17:11 | Paymob gateway keys resealed | agent | gateway read | docs/evidence/vault-controls-round3.md |
| 2026-12-06 03:05 | Database password (postgres role) | agent, owner-approved | `psql` connect as postgres on the session pooler; db-backup run 47591371067 green | this file, section 4 |
| 2026-12-06 06:29 EET | Database password (postgres role), second rotation: new value generated inside the vault and never displayed; the vault issued its one-time copy link | agent, owner-approved | `psql` connect as postgres on the session pooler with the stored value at 06:35 EET; `BACKUP_DB_URL` GitHub secret updated 04:29:53Z; db-backup run 47608495436 green | this file, section 4 |
| 2026-12-06 06:39 EET | Supabase account password (dashboard sign-in for ahmedahmed2009ar@gmail.com): replaced with a 24-character value generated inside the vault | agent, owner-approved | change accepted by Supabase from the signed-in session (redirect to the dashboard with `type=change`); the value is stored in the vault entry "Supabase login" | this file, section 4 |
| 2026-12-06 06:38 EET | Vercel token `quran-deploy` deleted (retired, not rotated) | agent, owner-approved | token list re-read without the row; the account returned `Removed Token successfully.`; grounds recorded above | this file, section 4 |
| 2026-12-06 06:51 EET | Instinct GitHub OAuth grant revoked from the account settings | agent, owner-approved | the account page confirms `Instinct has been revoked from your account.`; re-authorizing the application is the owner's call later | this file, section 4 |
| 2026-12-06 04:29 EET | Vercel access token: new token `orderly-ops-20261206` (scope `orderly-eg`, 90 days) written to the vault entry "Vercel deploy token"; the old team-wide token `quran-deploy` was still live at that moment and was retired at 06:38, row below | agent, owner-approved | project read 200, deployment list 200, single deployment read 200 | this file |

Rotations since 2026-12-03: the database password (twice, 03:05 and 06:29 on 2026-12-06), the Vercel
access token, and the Supabase account password. The GitHub credential under this schedule is not a
personal access token: it is the Instinct app's OAuth authorization on the account, so rotating it
would mean revoking and reconnecting that grant, which needs the owner.

The old team-wide Vercel token `quran-deploy` was **deleted on 2026-12-06 at 06:38 EET**, after the
owner approved retiring it (his word of 06:24 on 2026-12-06: any change that gets the item to 100).
The grounds recorded before deleting it: it was an access token created 2026-11-27 with no expiry, no
workflow in any of his GitHub repositories referenced a Vercel token, the only project named on it
(`quran-riwayat`) last deployed on 2026-11-28, and Orderly reads Vercel through the project-scoped
90-day token `orderly-ops-20261206`. The deletion is recorded in section 4 with its evidence.

The GitHub OAuth grant was **revoked on 2026-12-06 at 06:51 EET** from the account settings, after the owner
approved doing it himself rather than leaving it to him (his word: do the parts that needed his hand).
The account stays protected by two-factor, which he enabled on his own device at 05:53 after the
enrollment flow started here would not complete without his authenticator code. Re-authorizing the
application is his call and needs nothing from this plan. The 16 recovery codes were held in a vault entry
of their own, "GitHub Recovery Codes", separate from the entry that holds a password; the owner wrote all
16 on paper himself and the entry was **deleted on 2026-12-06 at 07:17 EET**, so paper is now the only copy. A GitHub
support ticket, #5106007, is open to confirm the enrollment on their side; it is a confirmation
request, not an open step in the plan.

## 5. Recovery matrix

| Account or asset | Who can recover | Route | Where the material is |
| --- | --- | --- | --- |
| Google orderlyeg.app@gmail.com | Ahmed only | Google account recovery, phone plus backup codes | phone holds the seed; 10 backup codes exist on paper in Ahmed's hands, and the vault copy was deleted 2026-12-06 |
| Supabase project and the database password for the `postgres` role | Ahmed, or the agent with his approval | Supabase dashboard reset, or the owner SQL connection | vault, the only copy until he opens the 06:29 copy link (section 8, item 3) |
| Admin panel MFA (one admin, one factor, switch on) | Ahmed | break-glass SQL in docs/admin-mfa.md, owner connection only | owner credential, not in this repo |
| Vercel | Ahmed | email sign-in on the Google mailbox | vault token for API reads only |
| GitHub | Ahmed | email sign-in on the Google mailbox, token as the API path; two-factor on since 2026-12-06 05:53 | vault password entry, and the 16 recovery codes on paper in Ahmed's hands; the vault copy was deleted 2026-12-06 07:17 |
| Shopify, Paymob, Brevo, TikTok | Ahmed | each provider's own reset, most of them through the Google mailbox | vault passwords |
| The vault itself | nobody | write-only by design, no export exists | recovery is a provider-side reset per account, Google first |
| Instinct access | Ahmed | his own account recovery | outside this repo |

The dependency that matters: Google is the reset channel for almost every other account, so Google
recovery is the master key. Its backup codes exist on paper in Ahmed's hands and no longer in the
vault, so a vault loss no longer takes them: the phone plus the paper copy are two independent
paths back into the account that resets everything else.

## 6. Break-glass

- **Admin MFA:** `update public.admin_security set require_totp = false` from the owner connection
  (docs/admin-mfa.md), then delete the lost factor from `auth.mfa_factors`. No API role can run it.
  It needs the Supabase owner credential, which lives in the vault, so a vault loss removes the way
  back in unless Ahmed holds his own copy. That copy is the reason for the OWNER step below.
- **Supabase project loss:** docs/RECOVERY.md and docs/DR-READINESS.md own the restore path.
- **Vault loss:** there is no export. The order is Google first (it resets the rest), then Supabase
  owner password from the dashboard, then rotate every credential in section 3 and re-enter it.

## 7. Rules for executing any step

1. No lockout: never remove a factor or a field before its replacement is proven with a real
   successful sign-in.
2. Never clear a secret that cannot be tested. A stale copy is cleared only after the live path is
   confirmed by the owner.
3. Every change lands with its log line in the same commit.
4. Any change to a live account needs the owner's word first, every time.

### Checking that the split still holds

One read, no values, safe to run any time: `tools vault list`, then look for `totp` in each entry's
`fields`. The split is intact when no entry reports it. On 2026-12-06 at 05:03 that read returned 89
entries and zero with a totp subfield, with "Orderly Google (orderlyeg.app@gmail.com)" carrying username
and password only. A new entry with a totp means somebody re-introduced the co-location and this item
should reopen.

## 8. Waiting on the owner

1. Closed 2026-12-06: the Google seed was cleared after he confirmed his phone holds it.
2. Closed 2026-12-06: the Google backup codes exist on paper with him, and the vault copy is deleted
   by his instruction.
3. OPEN, owner step, 2026-12-06: the database password lives in the vault as its only copy and there is
   no readable copy outside it yet. The second rotation of 06:29 EET issued a one-time copy link valid 7
   days (until 2026-12-13) and the link is not the copy: until the owner opens it, the value is reachable
   only from the vault, and a vault loss takes this credential with it. The route back is the Supabase
   dashboard reset (section 6) with his Google account. This stays open until he has the password
   somewhere he can read without the vault.
4. Approval for any password rotation on a live account, with his MFA code at the time.
5. Closed 2026-12-06: GitHub two-factor is on, and the recovery path is off the vault. The enrollment
   started from the browser stalled on the 6-digit code, so the owner completed it on his own device at
   05:53. The 16 recovery codes sat in the separate vault entry "GitHub Recovery Codes"; the vault is
   write-only, so no agent could read them out, and the owner wrote all 16 on paper himself (his
   confirmation at 07:17 EET). The entry was deleted at 07:17:47 EET in the same minute, and the vault
   listing no longer holds it. Paper is now the only copy of those codes. GitHub support ticket #5106007
   is a provider confirmation request only and is not a condition for closing this item.
6. Optional: connect 1Password if he wants Option B.
