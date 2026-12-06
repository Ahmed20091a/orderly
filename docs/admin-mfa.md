# Admin two-factor: the authenticator switch

An admin signs in with an emailed code. That code is a second factor, but it is not an authenticator: it depends on
the mailbox. `public.admin_security.require_totp` is the switch that makes a verified authenticator the only accepted
second factor for admins who have one.

The switch ships **off**. With it off, the emailed code is accepted for every admin. With it on, an admin who has a
verified TOTP factor must present `aal2`; their emailed code stops working. An admin who has **no** verified factor is
not affected by the switch at all, so turning it on cannot lock out an account that never enrolled.

What the database enforces, proven by `scripts/aal1-matrix-check.mjs` (13 checks): with the switch on and a verified
factor enrolled, an `aal1` session is refused with `mfa_required` on every one of the 14 admin RPCs, even when its
emailed code was verified for that session; an `aal2` session passes all 14; a second admin without a factor keeps
working; and the switch itself is not writable through the API (only the database owner can change it).

## Turn it on safely

1. Sign in to `/admin` with the emailed code as usual (aal1 is enough to reach the security page).
2. Open `/admin/mfa?mode=enroll`. Scan the QR with any authenticator app (Google Authenticator, 1Password, Authy) or
   enter the secret it shows. Enter the 6-digit code to finish. The factor is now verified for that admin.
3. Sign out and back in, and confirm `/admin` asks for the authenticator code and that one admin action works
   (for example opening the sellers list). This is the step that proves you are not locked out.
4. Only then flip the switch, from the Supabase SQL editor (owner connection):

   ```sql
   update public.admin_security set require_totp = true, updated_at = now();
   ```

5. Confirm the panel still works for you (aal2), and that the emailed code alone is now refused: sign in on a private
   window, take the emailed code, and try an admin action. It should say the second factor is required.

## Break-glass recovery

If the authenticator is lost, the emailed code is not enough while the switch is on. Recovery is one statement from the
owner connection (Supabase SQL editor or the `postgres` role), which no API role can run:

```sql
update public.admin_security set require_totp = false, updated_at = now();
```

That restores the emailed-code path for every admin immediately. Then remove the lost factor and enroll a new one:

```sql
delete from auth.mfa_factors where user_id = '<admin user id>' and factor_type = 'totp';
```

An admin who still has a working session and a verified factor can also unenroll it in the app, but the SQL above is the
path that works when nobody can sign in.

## Why it is not on by default

Turning it on for an account whose authenticator is not at hand is a lockout, and the panel has no self-service reset.
The switch is a per-project row, it is reversible in one statement, and the break-glass path above needs only the
database owner, so the decision belongs to the owner with the enrollment step already done, not to a default.

## Owner decision (2026-12-01) and what actually happened

On 2026-12-01 Ahmed decided to skip admin MFA: he had no authenticator app, and it was his call.

That decision was superseded the next day. The factor was enrolled and the switch was turned on, and
it has been on since 2026-12-02. Live check on 2026-12-06 02:46 EET:

- `public.admin_security.require_totp = true`
- one verified TOTP factor in `auth.mfa_factors`
- one row in `public.admins`

Consequence, and the reason this section is written this way: one admin with one factor means losing
that authenticator leaves nobody able to reach `/admin` until the break-glass statement above runs
from the owner connection. Ahmed keeps his own copy of the Supabase owner credential outside the
vault, so a vault loss does not also take away the way back in. See
docs/VAULT-ROTATION-RECOVERY.md for the rotation schedule, the recovery matrix and the open owner
steps.

## Enrollment plan (proposed 2026-12-01, completed 2026-12-02)

The reviewers asked for a dated stage for the switch. The stages below were planned for
2026-12-03 to 2026-12-05 and were actually completed on 2026-12-02, owner first. They are kept
here as the record of how it was done, not as a pending plan.

- **Stage 1, by 2026-12-03:** Ahmed enrolls an authenticator on his admin account
  (`/admin/mfa?mode=enroll`, steps 1-3 above) and confirms one aal2 sign-in works.
- **Stage 2, 2026-12-04:** Ahmed flips the switch (`require_totp = true`, one SQL statement
  above) after Stage 1 is confirmed. Only the owner runs this; it is one row and reversible
  in one statement (break-glass above).
- **Stage 3, 2026-12-05:** verify from a private window that the emailed code alone is
  refused for the enrolled admin, and that any admin without an authenticator still signs
  in with the emailed code. That second case is pinned in CI by
  `scripts/aal1-matrix-check.mjs` ("switch on: a second admin without an authenticator
  still works with the emailed code"), so a code change can never silently lock an
  unenrolled admin out.

Answer to the reviewers' question: no, the emailed-code fallback for an admin with no
factor does not conflict with the aal2 ask. aal2 binds the second factor to something the
admin holds; an admin who holds nothing cannot present aal2, and refusing them the email
path would be a lockout, not hardening. The matrix suite proves both halves on every run.
