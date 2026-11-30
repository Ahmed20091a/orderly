export type GoogleType = "seller" | "customer";
export type GoogleMode = "login" | "register";
export type AccountState = "seller" | "customer" | "none";

export type GoogleFacts = {
  intent: { type: GoogleType; mode: GoogleMode };
  /** identity_data.email_verified of the Google identity is exactly true */
  verified: boolean;
  state: AccountState;
  /** this attempt created the auth user (user and Google identity both seconds old) */
  createdNow: boolean;
  /** this attempt attached the Google identity to a user that already existed */
  linkedNow: boolean;
};

export type GoogleOutcome =
  | { kind: "signin"; as: GoogleType }
  | { kind: "choose" }
  | { kind: "refuse"; reason: "unverified" | "other_type" | "no_account"; cleanup: "none" | "delete_user" | "unlink" };

const undo = (f: GoogleFacts): "none" | "delete_user" | "unlink" => (f.createdNow ? "delete_user" : f.linkedNow ? "unlink" : "none");

/** One place that decides what a returning Google login may do. Nothing is trusted from the browser except the page the person started on. */
export function decideGoogle(f: GoogleFacts): GoogleOutcome {
  if (!f.verified) return { kind: "refuse", reason: "unverified", cleanup: undo(f) };
  if (f.state === "seller" || f.state === "customer") {
    if (f.state !== f.intent.type) return { kind: "refuse", reason: "other_type", cleanup: undo(f) };
    return { kind: "signin", as: f.state };
  }
  // the login page never creates or completes an account, whether this attempt made the user or an earlier half-finished one did
  if (f.intent.mode === "login") return { kind: "refuse", reason: "no_account", cleanup: undo(f) };
  return { kind: "choose" };
}

/**
 * Google was just attached to an account that already existed and that account's email only became confirmed through this very login.
 * That is the shape of an account somebody opened with this address before its owner did, so any password set on it is not the owner's.
 */
export function shouldRotatePassword(f: { linkedNow: boolean; confirmedNow: boolean; identityFresh?: boolean; otherIdentity?: boolean }): boolean {
  if (f.linkedNow && f.confirmedNow) return true;
  // the user row can be younger than the freshness window and still be somebody else's pre-registered account:
  // a Google identity that just appeared next to a password-style identity is enough, whatever the account's age.
  return f.identityFresh === true && f.otherIdentity === true;
}
