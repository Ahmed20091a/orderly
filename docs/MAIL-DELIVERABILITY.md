# Mail deliverability (free measures only)

Written 2026-12-02 (v10.1.42). No domain is owned, so no custom SPF, DKIM or DMARC can be published. Nothing here is a guarantee of inbox delivery.

## What is true today
- Mail goes through Brevo's SMTP relay from a shared Brevo sender domain (12961246.brevosend.com). Brevo signs it (DKIM) and its SPF/DMARC (p=reject) pass for that domain. The domain is shared, so its reputation is shared.
- Live test 2026-12-02 23:29 EET: the exact reset-code format, a version without the time stamp in the subject, and a plain-text-only version were each sent to two other Gmail inboxes. All 6 landed in the INBOX (Updates or Primary). Small sample, Gmail only. Outlook and Yahoo were not tested.
- The mails that landed in SPAM were sent from orderlyeg.app@gmail.com to the same address orderlyeg.app@gmail.com. Gmail treats that as a spoofed self-send. Real customers have other addresses, so this case is a test artifact, not what users see.

## Free measures applied (v10.1.42)
- Date header now present; Auto-Submitted: auto-generated and X-Auto-Response-Suppress headers added (marks the mail as a system mail, stops auto-replies).
- Already in place: sender name "Orderly", Reply-To set, multipart/alternative with a real plain-text part, UTF-8 base64, unique Message-ID, code first in the subject, no links, images or URLs in code mails, short and clear body.
- The pages tell users the mail can take a minute and to check Spam (no claim of inbox delivery).

## Enforced in code (الإيميل 6, round 2, 2026-12-04)
- Code mails (sign-up, admin, reset) are built with the plain layout: no `<a>`, no `<img>` and no http URL anywhere in the HTML, and the wordmark is styled text. Notice mails keep the logo.
- A code mail's subject is the code and nothing else: no time stamp is appended, so the code is the first thing in the inbox line and the phone notification.
- Notice mails keep the ` · HH:MM:SS` Cairo stamp on purpose, and that is not a leftover. A notice has no code to lead with, and the stamp is what keeps two attempts at the same action (for example two sign-up attempts from the same address) as separate conversations in the inbox instead of one thread that hides the second one. `outgoingSubject` in `src/lib/mailer.ts` is the single place that decides this by `kind`.
- Message-ID follows the From address's domain only when that domain is one we control; a public mailbox domain (gmail.com and the like) or anything malformed falls back to `orderly-eg.vercel.app`. MAIL_FROM is a gmail.com address, so the Message-ID on the wire is the site domain, not gmail.com.
- The Spam hint has one wording in `src/lib/spam-hint.ts`, used by the sign-up code step (first send and resend), forgot-password and admin MFA, so the pages cannot drift apart.
- Brevo adds its own open-tracking pixel to every mail it relays. The delivered HTML has no `<a>` and no vercel.app URL, but it does carry that one pixel. Removing it is a Brevo account setting, not code.
- `src/tests/code-mail.test.ts` fails if a code mail gains a link, an image or an http URL, if a code subject gains a time stamp, if a notice subject loses it, or if a new code mail is added that does not send with kind `code`.

## Not possible without a domain (needs a decision by the owner, no spend needed to decide)
1. Own sending domain with SPF, DKIM and DMARC on it. A domain costs money, so it is not done. Free subdomain services exist but are unreliable and often blocked by mail providers.
2. Brevo "authenticated domain" requires that domain too.
3. Until then: shared-sender reputation can change. If Gmail starts filing codes in Spam, the user is already told to check Spam.

## Checking placement again
Send the reset-code mail to a Gmail address that is not orderlyeg.app@gmail.com and read the labels (INBOX or SPAM). Do not test by sending to the sender address itself.
