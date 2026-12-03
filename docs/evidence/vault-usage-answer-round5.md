# Vault usage controls (answer to 12.2, from usage docs only)

- Write-only: saved passwords, card numbers and TOTP setup keys cannot be viewed or copied back by anyone, the user or the agent. The one exception is a short-lived link shown to the user alone when a password is created or changed.
- Fills happen in the browser without the value being returned to the agent. Logins fill only on the sites listed on the item; a site-limited item on any other site types nothing and returns an approval link for the owner.
- Authenticator codes are derived at fill time (a fill-only key). The setup key itself is never fillable.
- Approval links go to the owner, and the vault re-checks access on every use.
- Credential changes and rotations are recorded as events (copy-link issue, password change, allowed or declined site approvals).
- Whether password and TOTP should be stored apart or have a recovery plan is a design decision for the owner. It is parked for Ahmed and not answered here.
