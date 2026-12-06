# Vault access controls in practice — evidence notes, 2026-12-03 (round 3)

Reviewer deduction (Shopify 12): password and TOTP share one vault; access controls, audit
logs and independent recovery not demonstrated. Facts from this project's actual operation of
the vault (no secrets disclosed here):

- Write-only storage: stored passwords, TOTP seeds and keys cannot be read back by anyone,
  including the user and the agent. Listing entries returns names and which fields exist only
  (observed live: 70+ entries listed with field metadata, zero values).
- Site-limited fills: each entry is bound to its websites. A fill on any other site types
  nothing and instead issues an approval link that only the user can tap. Demonstrated twice on
  2026-12-03 ~17:05–17:11: the Paymob key fills required Ahmed's explicit approval on each link
  before anything was typed.
- TOTP handling: only a derived 6-digit code can fill; the TOTP setup seed itself is never
  fillable or retrievable. The authenticator enrollment on orderlyeg.app@gmail.com (17:00) used
  a vault-generated confirmation code accepted by Google on the first try.
- Rotation evidence: GATEWAY_SEAL_KEY rotated to a fresh 64-char value (16:50, Vercel
  production env + vault synced); test seller 3 password reset to a new random value (17:05);
  Paymob gateway keys re-sealed server-side (17:11). Each rotation returned a copy link shown to
  the user alone, valid 7 days or until the next change.
- Audit trail: every approval grant/decline produces a notice with time and target site; the
  session log of fills (site, entry, field type — never values) is preserved in the agent
  transcript.

Known limitation (kept open, not waived): password + TOTP for the same account co-located in
one vault is a single-point-of-compromise design; a split-storage/recovery plan remains a
registered open item (الأمان 14 on the board). This note is operational evidence of the
controls that exist, not an independent security audit.

## Update, 2026-12-06: the co-location is gone

The paragraph above stays as written on 2026-12-03. What changed since, and what a reviewer should
read instead of that paragraph:

- The TOTP seed is out of the vault. The Google entry keeps username and password; the seed lives only
  in Ahmed's authenticator on his phone. The admin entry's dead copy was cleared the same night. A live
  listing on 2026-12-06 at 05:03 returns 89 entries and **zero** carrying a totp subfield.
- The backup-codes entry is deleted from the vault on Ahmed's instruction. He wrote the 10 codes on
  paper himself; a login entry holding them next to the account password was the co-location itself.
- The split, the rotation schedule and the recovery matrix now live in
  `docs/VAULT-ROTATION-RECOVERY.md`, with the executed changes logged by date and the owner steps that
  remain.
- One rotation has run under that schedule since: the Vercel access token, replaced with a
  project-scoped 90-day token; the old team-wide token was kept live by the owner's decision.

Still true from the note above: fills and approvals are recorded only in the agent transcript, which is
not an independent audit log, and this is still operational evidence rather than a security audit.
