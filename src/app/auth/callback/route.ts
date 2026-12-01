import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { ROLE_COOKIE } from "@/lib/role-hint";
import { INTENT_COOKIE, readIntent } from "@/lib/google-intent";
import { decideGoogle, shouldRotatePassword } from "@/lib/google-decision";
import { enforceClientLimit } from "@/lib/rate-limit";
import { deleteAuthUser, serviceRpc, supabaseServer, updateAuthUser } from "@/lib/supabase/server";

export const runtime = "nodejs";

const FRESH_MS = 120_000;
const site = () => process.env.NEXT_PUBLIC_SITE_URL ?? "";

function back(path: string, clearSession = false) {
  const res = NextResponse.redirect(`${site()}${path}`, 303);
  res.cookies.delete(INTENT_COOKIE);
  res.headers.set("Cache-Control", "no-store");
  if (clearSession) res.cookies.delete(ROLE_COOKIE);
  return res;
}

const pageFor = (type: "seller" | "customer", mode: "login" | "register") =>
  type === "seller" ? (mode === "login" ? "/login" : "/register") : mode === "login" ? "/account/login" : "/account/register";

export async function GET(req: NextRequest) {
  const intent = readIntent(req.cookies.get(INTENT_COOKIE)?.value);
  const code = req.nextUrl.searchParams.get("code");
  if (!intent || !code) return back("/login?google=expired");
  const page = pageFor(intent.type, intent.mode);
  const limited = await enforceClientLimit("google-callback", 30, 15 * 60 * 1000);
  if (!limited.ok) return back(`${page}?google=busy`);

  const supabase = await supabaseServer();
  const exchanged = await supabase.auth.exchangeCodeForSession(code);
  if (exchanged.error || !exchanged.data.user) return back(`${page}?google=failed`, true);
  const user = exchanged.data.user;
  // The intent nonce is single-use and bound to the account that completed the flow: it is
  // consumed after the exchange and stamped with this user, so one intent cannot be replayed by
  // a second account.
  const used = await serviceRpc("google_use_nonce", { p_nonce: intent.n, p_user: user.id });
  if (used.error || used.data !== true) {
    await supabase.auth.signOut();
    return back(`${page}?google=expired`, true);
  }
  const identity = (user.identities ?? []).find((i) => i.provider === "google");
  const refuse = async (reason: string) => {
    await supabase.auth.signOut();
    return back(`${page}?google=${reason}`, true);
  };
  if (!identity) return refuse("failed");

  // a missing or unparseable time is never read as "old": identity unknown = fresh, user unknown = not fresh (both lean to "linked", never "created")
  const isFresh = (iso: string | null | undefined, whenUnknown: boolean) => {
    const t = iso ? Date.parse(iso) : NaN;
    return Number.isFinite(t) ? Date.now() - t < FRESH_MS : whenUnknown;
  };
  const identityFresh = isFresh(identity.created_at, true);
  const userFresh = isFresh(user.created_at, false);
  const state = await serviceRpc("google_account_state", { p_user: user.id });
  if (state.error) return refuse("failed"); // before any decision or destructive cleanup
  const outcome = decideGoogle({
    intent,
    verified: (identity.identity_data as { email_verified?: unknown } | undefined)?.email_verified === true,
    state: state.data === "seller" || state.data === "customer" ? state.data : "none",
    createdNow: identityFresh && userFresh,
    linkedNow: identityFresh && !userFresh,
  });

  const confirmedNow = isFresh(user.email_confirmed_at, true);
  const owes = await serviceRpc("google_rotation_pending", { p_user: user.id });
  if (owes.error) return refuse("failed"); // an unreadable marker is not "nothing owed"
  const otherIdentity = (user.identities ?? []).some((i) => i.provider !== "google");
  const mustRotate =
    shouldRotatePassword({ linkedNow: identityFresh && !userFresh, confirmedNow, identityFresh, otherIdentity }) || owes.data === true;

  // the address was confirmed by this Google login, so a password set earlier on this account came from whoever opened it first.
  // Marker first: if the server dies or a step fails, a later login or the daily job finishes it.
  // Both the marker write and the final clear must CONFIRM their state, and the rotation is claimed
  // atomically so the cron worker never rotates the same account at the same time.
  const rotateNow = async (): Promise<boolean> => {
    const marked = await serviceRpc("set_google_rotation", { p_user: user.id, p_pending: true });
    if (marked.error || marked.data !== true) return false;
    const claimed = await serviceRpc("claim_google_rotation", { p_user: user.id });
    // the token is the fence: only its holder may clear the marker, so a stalled worker cannot finish someone else's rotation
    const token = claimed.error || !claimed.data ? null : claimed.data;
    if (token === null) return false;
    const rotated = await updateAuthUser(user.id, { password: randomBytes(32).toString("hex") }).catch(() => null);
    if (!rotated?.ok) return false;
    // the old password may have been used to open sessions on this account: end every session
    const revoked = await serviceRpc("revoke_user_sessions", { p_user: user.id });
    if (revoked.error) return false;
    // a marker that cannot be confirmed cleared is not "done": fail closed and retry on the next login
    const cleared = await serviceRpc("finish_google_rotation", { p_user: user.id, p_token: token });
    if (cleared.error || cleared.data !== true) return false;
    return true;
  };
  const rotationFailed = async () => {
    // audited: fixed token, no free text
    await serviceRpc("audit_google_rotation_failed", { p_user: user.id }).catch(() => undefined);
    // marker stays set; unlink so a retry is judged as a fresh link too
    await supabase.auth.unlinkIdentity(identity).catch(() => undefined);
    return refuse("failed");
  };

  if (outcome.kind === "refuse") {
    if (outcome.cleanup === "delete_user") {
      await supabase.auth.signOut();
      const gone = await deleteAuthUser(user.id).catch(() => false);
      if (!gone) {
        // could not delete: at least neutralise the password and sessions; if that fails too, leave an audit trace
        const rotated = await rotateNow().catch(() => false);
        if (!rotated) await serviceRpc("audit_google_rotation_failed", { p_user: user.id, p_reason: "cleanup_failed" }).catch(() => undefined);
      }
      return back(`${page}?google=${outcome.reason}`, true);
    }
    // refusing must not skip rotation: this login may already have confirmed someone else's pre-registered account
    if (mustRotate && !(await rotateNow().catch(() => false))) return rotationFailed();
    if (outcome.cleanup === "unlink") {
      // supabase-js resolves with { error }; it does not throw, so check the result instead of .catch
      const unlinked = await supabase.auth.unlinkIdentity(identity);
      if (unlinked.error) {
        await supabase.auth.signOut();
        return refuse("failed"); // a failed unlink must not pass for a clean refusal
      }
    }
    await supabase.auth.signOut();
    return back(`${page}?google=${outcome.reason}`, true);
  }
  if (mustRotate) {
    if (!(await rotateNow().catch(() => false))) return rotationFailed();
    return refuse("relogin");
  }
  if (outcome.kind === "choose") return back(`/auth/choose?t=${intent.type}`);

  const res = back(outcome.as === "customer" ? "/account/orders" : "/dashboard");
  res.cookies.set(ROLE_COOKIE, outcome.as, { path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 7 });
  return res;
}
