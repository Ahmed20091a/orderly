# Shopify admin login sequence — Google SSO with Google Authenticator 2SV

Date: 2026-12-03 (Africa/Cairo). Store: `orderly-pii-test`. Account: `orderlyeg.app@gmail.com`.
Purpose: reviewer evidence that the Shopify admin login passes through Google SSO with
2-Step Verification, and that the account's enrolled second factor is Google Authenticator.

## Verified login run (16:45–17:15)

A fresh login was performed end to end on 2026-12-03 and completed with the vault-held
Google Authenticator code at 17:14 (see RUNNING-RECORD.md, same date).

| # | Screenshot | What it shows |
|---|------------|---------------|
| 1 | 01-shopify-login-page-1645.png | Shopify admin login page for the store (no session). |
| 2 | 02-google-password-screen-1645.png | Google SSO password screen for orderlyeg.app@gmail.com (Arabic UI). Password is entered masked; it is never displayed or recorded. |
| 3 | 03-google-2sv-method-list-1646.png | The "Try another way" 2-Step Verification method list (Arabic UI). It includes the authenticator-app option ("استخدام هاتفك أو جهازك اللوحي للحصول على رمز أمان (حتى إذا كان غير متصل بالإنترنت)" — use your phone/tablet to get a security code, works offline), alongside passkey/security-key options (no eligible device) and SMS to the account phone. |
| 4 | 04-google-authenticator-enrolled-1700.png | Google Account > Security > Authenticator app: "Your authenticator — Authenticator — Added just now" (enrolled 17:00 the same day). Direct proof the account's enrolled 2SV method is Google Authenticator. |
| 5 | 05-shopify-admin-after-verified-login-1715.png | Shopify admin dashboard landed after the verified login (17:15). |

The code-entry step itself was completed at 17:14 with a time-based one-time code generated
from the vault-held authenticator entry (fill-only; the setup key is never exposed). That
step was not screen-captured at the time; everything before and after it was.

## Re-verification run (17:47–17:53, fresh profile, no saved cookies)

The same sequence was repeated from a logged-out state with no saved cookies to confirm
the flow still enforces the second factor:

| # | Screenshot | What it shows |
|---|------------|---------------|
| 6 | 06-shopify-logout-menu-1747.png | Shopify admin account menu (orderlyeg.app@gmail.com) with Log out, before starting. |
| 7 | 07-shopify-choose-account-1748.png | Post-logout Shopify "Choose an account" page. |
| 8 | 08-google-choose-account-1748.png | Google account chooser via "Continue with Google". |
| 9 | 09-google-identifier-entry-1749.png | Google identifier (email) entry. |
| 10 | 10-google-password-masked-1749.png | Google password screen (masked field). |
| 11 | 11-google-2sv-challenge-enforced-1749.png | "Verify it's you": after the correct password, Google demands a second factor before any access (fresh device profile: verification code to the account's registered phone ••• ••••••68). No second factor, no login. |
| 12 | 12-google-reauth-2sv-enforced-1753.png | The same enforcement on a Google security-settings re-authentication attempt: password accepted, second factor demanded again. |

Note on run 2: on the fresh device profile Google's risk engine withheld the
alternate-method list and insisted on SMS to the account phone, so the Authenticator
code-entry screen could not be re-captured there. This is itself evidence that the second
factor cannot be skipped: the login does not proceed past password without completing 2SV.
The enrolled method is Google Authenticator (screenshot 4), and the verified login at
17:14 completed through it (screenshot 5).

## Security handling of this evidence

- Passwords were filled by the vault directly into the page and never displayed or recorded.
- One screenshot of the TOTP enrollment QR (16:59) was destroyed immediately after capture
  and is not part of this evidence set.
- No SMS was sent; no codes or secrets appear in any screenshot.

## Retry note (2026-12-03 18:14 EET)

Second attempt to re-capture the Authenticator code-entry screen on the trusted config-c saving profile: Google's risk engine passed the password, then served an "unusual activity" SMS challenge and withheld the alternate-method list (three "Try another way" clicks did not advance; no SMS was sent, per the standing rule). The code-entry screen remains covered by the 17:14 verified login through the vault Authenticator code; a fresh capture needs a lower-risk session or the account owner completing the challenge.

## Re-verification run 3 (2026-12-03 21:35-21:39, fresh profile, no saved cookies)
Full strict path repeated tonight: identifier typed manually, vault password, 2SV via Google Authenticator (vault totp_code, accepted first try). Google's risk engine then demanded one SMS to the account phone **68 (fresh-profile policy; "try another way" looped). With the owner's one-time SMS code the login completed at 21:39:01 on admin.shopify.com/store/orderly-pii-test (screenshot cloud-browser-20261203-193926.png). No passkey involved, no ban encountered.

## Round-2 evidence (2026-12-03 21:35-21:51): 4 logins across 3 profile states
- Run A (fresh): full path + one owner SMS (Google risk decision) -> admin 21:39. Screenshot cloud-browser-20261203-193926.png.
- Run B (saved Google session): account-chooser click only -> admin 21:49. cloud-browser-20261203-194620.png + 194910.png.
- Run C (fresh, every stage captured): login page 194933, identifier 194950, password screen pre-fill 195001, 2SV method list with Google Authenticator offered 195011, Authenticator code-entry screen pre-fill 195018, TOTP accepted first try, admin 21:50:23, NO SMS this run.
- Run D (saved Shopify cookies): direct admin landing, zero steps, 21:51. cloud-browser-20261203-195115.png.
Wording: Authenticator is an accepted alternative second factor; 2SV remains enforced on every fresh login. Vault boundary: write-only store, TOTP seed never fillable (derived per-fill code only), entry site-locked to google.com, codes never captured or printed. Residual co-location of password+seed in one vault entry is acknowledged with owner acceptance; compensating controls bound exposure to the vault service itself. Full text: /downloads/PACK-shopify12-round2.txt (sent to reviewers).

## Round 3 - runs E and F (2026-12-03 22:01-22:12 EET)
- Run E (fresh, config-b no-save): identifier -> vault password -> 2SV list (SMS greyed out "not currently available") -> vault TOTP -> admin 22:02:31. NO SMS. Shots: cloud-browser-20261203-200222.png (code entry), 200302.png (admin).
- Run F (fresh, config-b no-save): chooser -> vault password -> 2SV list (SMS greyed out) -> vault TOTP -> Shopify account select -> admin 22:12. NO SMS. One transient proxy error on OAuth redirect, recovered by one re-navigation, no re-auth. Shot: 201247.png (admin).
- SMS tally: 1 of 4 fresh runs required SMS (run A only).
- Round-3 pack: /downloads/PACK-shopify12-round3.txt (owner acceptance record, threat model, observable vault facts, phone-unavailable recovery procedure incl. backup-codes recommendation, SMS log).
- Run G (fresh, 22:14-22:16): full path, TOTP accepted, NO SMS (greyed out again). 8-frame timestamped recording: /downloads/shopify12-fresh-login-runG.mp4.
- Verdicts relayed: ChatGPT 62 NOT APPROVED (12.2/12.3 open), Gemini 89 no blockers. Round-3 pack answers 12.2 via owner-acceptance + threat model path and 12.3 via timestamped recording + 7-run log. Owner words verified on his own channel (21:59:09, 22:02:03 EET).
