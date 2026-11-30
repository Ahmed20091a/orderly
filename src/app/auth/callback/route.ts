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
  const identity = (user.identities ?? []).find((i) => i.provider === "google");
  const refuse = async (reason: string) => {
    await supabase.auth.signOut();
    return back(`${page}?google=${reason}`, true);
  };
  if (!identity) return refuse("failed");

  const now = Date.now();
  const identityFresh = now - new Date(identity.created_at ?? 0).getTime() < FRESH_MS;
  const userFresh = now - new Date(user.created_at).getTime() < FRESH_MS;
  const state = await serviceRpc("google_account_state", { p_user: user.id });
  const outcome = decideGoogle({
    intent,
    verified: (identity.identity_data as { email_verified?: unknown } | undefined)?.email_verified === true,
    state: state.data === "seller" || state.data === "customer" ? state.data : "none",
    createdNow: identityFresh && userFresh,
    linkedNow: identityFresh && !userFresh,
  });

  if (outcome.kind === "refuse") {
    if (outcome.cleanup === "unlink") await supabase.auth.unlinkIdentity(identity).catch(() => undefined);
    await supabase.auth.signOut();
    if (outcome.cleanup === "delete_user") await deleteAuthUser(user.id).catch(() => false);
    return back(`${page}?google=${outcome.reason}`, true);
  }
  if (state.error) return refuse("failed");
  const confirmedNow = now - new Date(user.email_confirmed_at ?? 0).getTime() < FRESH_MS;
  const owes = await serviceRpc("google_rotation_pending", { p_user: user.id });
  const mustRotate = shouldRotatePassword({ linkedNow: identityFresh && !userFresh, confirmedNow }) || owes.data === true;
  if (mustRotate) {
    // the address was confirmed by this Google login, so a password set earlier on that account came from whoever opened it first.
    // Write the marker first: if the server dies or the rotation fails, a later login or the daily job finishes it.
    const marked = await serviceRpc("set_google_rotation", { p_user: user.id, p_pending: true });
    const rotated = marked.error ? null : await updateAuthUser(user.id, { password: randomBytes(32).toString("hex") }).catch(() => null);
    if (!rotated?.ok) {
      // the marker stays set on purpose; unlink so the next attempt is judged as a fresh link too
      await supabase.auth.unlinkIdentity(identity).catch(() => undefined);
      return refuse("failed");
    }
    // the old password may have been used to open sessions on this account: end every session, then ask for one clean Google login
    const revoked = await serviceRpc("revoke_user_sessions", { p_user: user.id });
    if (revoked.error) return refuse("failed");
    await serviceRpc("set_google_rotation", { p_user: user.id, p_pending: false });
    return refuse("relogin");
  }
  if (outcome.kind === "choose") return back(`/auth/choose?t=${intent.type}`);

  const res = back(outcome.as === "customer" ? "/account/orders" : "/dashboard");
  res.cookies.set(ROLE_COOKIE, outcome.as, { path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 7 });
  return res;
}
