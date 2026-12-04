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

/** Which form the admin may be shown. "unknown" means the policy did not arrive, and the
 *  page must show its error state instead of guessing — guessing used to open the emailed
 *  form for an admin who could not use it. */
export type AdminMfaForm = "app" | "email" | "unknown";

/** True only when the emailed code can actually unlock the admin panel. */
export function adminEmailCodeAllowed(policy: AdminMfaPolicy): boolean {
  if (!policy) return false;
  return !(policy.enforced && policy.enrolled);
}

/**
 * The form the admin lands on. A verified authenticator, or a policy that closes the emailed
 * path, both open on the app-code field. Anything the page cannot decide opens on nothing at
 * all: a null policy with no factor returns "unknown", never "email".
 */
export function adminMfaMethodFor(input: { hasFactor: boolean; policy: AdminMfaPolicy }): AdminMfaForm {
  if (input.hasFactor) return "app";
  if (!input.policy) return "unknown";
  return adminEmailCodeAllowed(input.policy) ? "email" : "app";
}

/** Runs the two requests the MFA page needs and turns them into one answer. Kept here, not
 *  inside the page, so a retry can be tested: calling it again calls both requests again. */
export async function resolveAdminMfa(calls: {
  factor: () => Promise<boolean>;
  policy: () => Promise<AdminMfaPolicy>;
}): Promise<{ form: AdminMfaForm; policy: AdminMfaPolicy; failed: boolean }> {
  const [factorResult, policyResult] = await Promise.allSettled([calls.factor(), calls.policy()]);
  if (factorResult.status === "rejected" || policyResult.status === "rejected") {
    return { form: "unknown", policy: null, failed: true };
  }
  return {
    form: adminMfaMethodFor({ hasFactor: factorResult.value, policy: policyResult.value }),
    policy: policyResult.value,
    failed: false,
  };
}

/** True while the page must hold its blank shell instead of drawing a form. Enrolling has no
 *  policy decision to make, so a null method must never blank that screen: the panel layout
 *  sends an admin who still has to enrol straight to it. */
export function adminMfaHoldsShell(input: {
  ready: boolean;
  mode: "enroll" | "verify";
  method: AdminMfaForm | null;
}): boolean {
  if (!input.ready) return true;
  if (input.mode === "enroll") return false;
  return input.method === null;
}

/** Runs the authenticator check, then records the sign-in only when the code was accepted.
 *  Kept here (not inline in the page) so a test can assert the record never runs after a
 *  rejected code, and that a failed record cannot turn a good code into an error. */
export type MfaVerifyResult = { ok: true; data: null } | { ok: false; error: string };

export async function verifyThenRecord(
  verify: () => Promise<MfaVerifyResult>,
  record: () => Promise<unknown>,
): Promise<MfaVerifyResult> {
  const result = await verify();
  if (!result.ok) return result;
  try {
    await record();
  } catch {
    // the admin is already signed in; a failed audit write must not undo a good code
  }
  return result;
}
