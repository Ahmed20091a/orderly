/**
 * Who may use the emailed admin code.
 *
 * The panel only accepts a session whose own token is aal2 (see isAdminAction in
 * src/app/actions/auth.ts). An emailed code cannot raise the token's aal, so once TOTP is
 * both enforced and enrolled the emailed path cannot unlock anything. It is therefore
 * refused on the server and never offered in the UI — not even for the first render, which
 * is why the page resolves this decision before it draws either form.
 */
export type AdminMfaPolicy = { enforced: boolean; enrolled: boolean } | null;

/** True only when the emailed code can actually unlock the admin panel. */
export function adminEmailCodeAllowed(policy: AdminMfaPolicy): boolean {
  if (!policy) return false;
  return !(policy.enforced && policy.enrolled);
}

/**
 * The form the admin lands on. A verified authenticator, or a policy that closes the emailed
 * path, both open on the app-code field; anything else opens on the emailed code.
 */
export function adminMfaMethodFor(input: { hasFactor: boolean; policy: AdminMfaPolicy }): "app" | "email" {
  if (input.hasFactor) return "app";
  // No verified factor yet means the policy cannot be enforced+enrolled for this admin, so
  // an unresolved policy still opens on the emailed code. Once a factor exists the app field
  // wins, which is also what keeps the unusable option off the screen.
  if (input.policy && !adminEmailCodeAllowed(input.policy)) return "app";
  return "email";
}
