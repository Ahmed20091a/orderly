"use server";

import { canonicalEmail } from "@/lib/email-canon";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { ROLE_COOKIE } from "@/lib/role-hint";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetCodeSchema,
  newPasswordSchema,
} from "@/lib/validation";
import { supabaseServer } from "@/lib/supabase/server";
import { hashCode, newCode, pepperAvailable, sessionIdFromToken } from "@/lib/admin-code";
import { mailerConfigured, sendMail } from "@/lib/mailer";
import { z } from "zod";
import { beginEmailSignup, confirmWithCode, sendSignupCode } from "@/lib/signup-code";
import { RESET_TICKET_COOKIE, setPasswordWithTicket, sendResetCode, verifyResetCode } from "@/lib/reset-code";
import { codeMail } from "@/lib/email-templates";
import { background } from "@/lib/background";
import { notifyOwnerSignup } from "@/lib/owner-notify";
import { serviceRpc } from "@/lib/supabase/server";
import { enforceClientLimit, enforceRateLimit, hashIdentity, tooMany } from "@/lib/rate-limit";
import type { AdminAccess, Result, Session } from "@/lib/types";

function firstIssue(error: { issues: { message: string }[] }) {
  return error.issues[0]?.message ?? "بيانات غير صالحة";
}

function translate(message: string) {
  const text = message.toLowerCase();
  if (text.includes("invalid login credentials")) return "البريد الإلكتروني أو كلمة السر غير صحيحة";
  if (text.includes("email not confirmed")) return "لازم تفعّل بريدك الإلكتروني أولًا";
  if (text.includes("user already registered")) return "البريد الإلكتروني مستخدم بالفعل";
  if (text.includes("rate limit") || text.includes("too many")) return "محاولات كثيرة، جرب بعد شوية";
  if (text.includes("database error")) return "تعذر إنشاء الحساب، جرب تاني";
  if (text.includes("password")) return "كلمة السر ضعيفة، استخدم 8 حروف ورقم على الأقل";
  return "حصل خطأ غير متوقع، جرب تاني";
}

type ServerClient = Awaited<ReturnType<typeof supabaseServer>>;

/** The caller's own admin state, read inside the database (admin_access RPC). */
async function readAccess(supabase: ServerClient) {
  const { data } = await supabase.rpc("admin_access");
  const state = (data ?? {}) as {
    admin?: boolean;
    aal?: string;
    jwt_aal?: string;
    totp_enforced?: boolean;
    totp_enrolled?: boolean;
  };
  return {
    admin: state.admin === true,
    aal: state.aal ?? "aal1",
    jwtAal: state.jwt_aal ?? "aal1",
    totpEnforced: state.totp_enforced === true,
    totpEnrolled: state.totp_enrolled === true,
  };
}

/** A customer account has a row in customers (RLS: only the caller's own row is visible). */
async function isCustomerUser(supabase: ServerClient, userId: string) {
  const { data } = await supabase.from("customers").select("id").eq("id", userId).maybeSingle();
  return Boolean(data);
}

/** Two buckets per sensitive operation: per client address and per account. */
async function limitSensitive(scope: string, account: string, ipLimit: number, accountLimit: number, windowMs: number) {
  const byClient = await enforceClientLimit(scope, ipLimit, windowMs);
  if (!byClient.ok) return byClient;
  return enforceRateLimit(`${scope}-acct`, account.trim().toLowerCase(), accountLimit, windowMs);
}

export async function signUpAction(input: unknown): Promise<Result<Session>> {
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const burst = await enforceClientLimit("signup-burst", 3, 10 * 1000);
  if (!burst.ok) return tooMany(burst);
  const limited = await limitSensitive("signup", canonicalEmail(parsed.data.email), 20, 10, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);

  const { email, password, storeName, ownerName, phone } = parsed.data;
  // The profile fields are read by the handle_new_user trigger, which creates the seller row.
  const started = await beginEmailSignup(email, password, { store_name: storeName, owner_name: ownerName, phone });
  if (!started.ok) return { ok: false, error: started.error };
  background(() => notifyOwnerSignup(storeName));
  return {
    ok: true,
    data: { userId: started.userId, email, storeName, isAdmin: false, pendingConfirmation: true, codeSent: true },
  };
}

const codeInputSchema = z.object({
  email: loginSchema.shape.email,
  password: z.string().min(1).max(200),
  code: z.string().trim().regex(/^\d{6}$/, "اكتب الكود المكوّن من 6 أرقام"),
  audience: z.enum(["seller", "customer", "any"]),
});

/** Confirms the account with the emailed code, then signs the person in. */
export async function verifySignupCodeAction(input: unknown): Promise<Result<Session>> {
  const parsed = codeInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const byClient = await enforceClientLimit("signup-verify", 30, 60 * 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const byEmail = await enforceRateLimit("signup-verify-acct", parsed.data.email.toLowerCase(), 30, 60 * 60 * 1000);
  if (!byEmail.ok) return tooMany(byEmail);
  const confirmed = await confirmWithCode(parsed.data.email, parsed.data.code);
  if (!confirmed.ok) return { ok: false, error: confirmed.error };
  return signInAction(parsed.data.email, parsed.data.password, parsed.data.audience);
}

/** Sends a new code to an unconfirmed address. The answer is the same whether or not such an account exists. */
export async function resendSignupCodeAction(input: unknown): Promise<Result<null>> {
  const parsed = z.object({ email: loginSchema.shape.email }).safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const byClient = await enforceClientLimit("signup-resend", 30, 60 * 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const pending = await serviceRpc("unconfirmed_user_by_email", { p_email: parsed.data.email });
  // The 10 second wait is counted per address for everyone, so it never shows whether the account exists.
  const wait = await enforceRateLimit("signup-wait", parsed.data.email.trim().toLowerCase(), 1, 10 * 1000);
  if (!wait.ok) return wait.reason === "limited" ? { ok: false, error: "استنى 10 ثواني قبل ما تطلب كود جديد" } : tooMany(wait);
  if (typeof pending.data === "string") await sendSignupCode(pending.data, parsed.data.email);
  return { ok: true, data: null };
}


/** Security-event audit (27-point item 26): failed sign-ins and lockouts become append-only audit rows.
 *  Never blocks sign-in, never stores the email or IP - the same HMAC identity the rate limiter uses. */
async function auditSignin(outcome: "failed" | "limited", email: string): Promise<void> {
  try {
    await serviceRpc("audit_auth_signin", { p_outcome: outcome, p_identity_hash: hashIdentity(email.trim().toLowerCase()) });
  } catch {
    // auditing must never break the sign-in path
  }
}

export async function signInAction(email: string, password: string, audience?: string): Promise<Result<Session>> {
  const parsed = loginSchema.safeParse({ email, password });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const limited = await limitSensitive("signin", parsed.data.email, 8, 10, 15 * 60 * 1000);
  if (!limited.ok) {
    await auditSignin("limited", parsed.data.email);
    return tooMany(limited);
  }

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) {
    // One answer for a wrong password and for an address with no account, so the form cannot be used to list accounts.
    await auditSignin("failed", parsed.data.email);
    return { ok: false, error: translate(error?.message ?? "") };
  }

  const { data: seller, error: sellerError } = await supabase
    .from("sellers")
    .select("store_name, status")
    .eq("id", data.user.id)
    .maybeSingle();
  // If the status cannot be read, nobody is let in: a failed lookup must never look like "not suspended".
  if (sellerError) {
    await supabase.auth.signOut();
    return { ok: false, error: "تعذر التحقق من حالة الحساب، جرب تاني بعد شوية" };
  }

  const isAdmin = (await readAccess(supabase)).admin;
  const isCustomer = !seller && (await isCustomerUser(supabase, data.user.id));

  // A suspended merchant is not let in at all (the database also blocks every read and write for it).
  if (seller?.status === "suspended" && !isAdmin) {
    await supabase.auth.signOut();
    return { ok: false, error: "الحساب ده موقوف. كلّم فريق Orderly على واتساب عشان نرجّعه." };
  }

  // Admin accounts never sign in through the public merchant/customer pages (owner ask,
  // 2 Dec 2026): they get the same generic failure as a wrong password and the session is
  // dropped, so these pages can neither route to nor reveal an admin. The admin area has
  // its own login page (which calls this action with no audience).
  if (isAdmin && audience) {
    await supabase.auth.signOut();
    return { ok: false, error: "البريد الإلكتروني أو كلمة السر غير صحيحة" };
  }

  // Customer and merchant accounts are separate: each sign-in page admits only its own kind.
  // The mismatch is only revealed after the right password, then the session is dropped.
  if (audience === "customer" && !isCustomer) {
    await supabase.auth.signOut();
    return { ok: false, error: "ده حساب تاجر. سجّل دخولك من صفحة دخول التاجر." };
  }
  if (audience !== "customer" && audience !== "any" && isCustomer) {
    await supabase.auth.signOut();
    return { ok: false, error: "ده حساب عميل. سجّل دخولك من صفحة دخول العميل." };
  }

  const jar = await cookies();
  jar.set(ROLE_COOKIE, isAdmin ? "admin" : isCustomer ? "customer" : "seller", { path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 7 });
  return {
    ok: true,
    data: {
      userId: data.user.id,
      email: data.user.email ?? parsed.data.email,
      storeName: seller?.store_name ?? "",
      isAdmin,
      ...(isCustomer ? { isCustomer: true } : {}),
    hasStore: Boolean(seller),
    },
  };
}

export async function signOutAction(): Promise<void> {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  (await cookies()).delete(ROLE_COOKIE);
  revalidatePath("/");
}

export async function requestPasswordResetAction(email: string): Promise<Result<null>> {
  const parsed = forgotPasswordSchema.safeParse({ email });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const limited = await limitSensitive("reset", parsed.data.email, 5, 3, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const sent = await sendResetCode(parsed.data.email);
  if (!sent.ok) return { ok: false, error: sent.error };
  return { ok: true, data: null };
}

/** Step 2: the code from the email. A right code opens the password page through a short-lived signed cookie. */
export async function verifyResetCodeAction(input: unknown): Promise<Result<null>> {
  const parsed = resetCodeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const byClient = await enforceClientLimit("reset-verify", 20, 60 * 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const byEmail = await enforceRateLimit("reset-verify-acct", parsed.data.email.trim().toLowerCase(), 10, 60 * 60 * 1000);
  if (!byEmail.ok) return tooMany(byEmail);
  const checked = await verifyResetCode(parsed.data.email, parsed.data.code);
  if (!checked.ok) return { ok: false, error: checked.error };
  (await cookies()).set(RESET_TICKET_COOKIE, checked.ticket, { httpOnly: true, secure: true, sameSite: "strict", path: "/forgot-password", maxAge: 10 * 60 });
  return { ok: true, data: null };
}

/** Step 3: the new password. The password changes and every session of the account ends. */
export async function setNewPasswordAction(input: unknown): Promise<Result<null>> {
  const parsed = newPasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const byClient = await enforceClientLimit("reset-set", 20, 60 * 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const jar = await cookies();
  const done = await setPasswordWithTicket(jar.get(RESET_TICKET_COOKIE)?.value, parsed.data.password);
  if (!done.ok) return { ok: false, error: done.error };
  jar.delete({ name: RESET_TICKET_COOKIE, path: "/forgot-password" });
  jar.delete(ROLE_COOKIE);
  return { ok: true, data: null };
}

export async function getSessionAction(): Promise<Session | null> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  // One call for the seller row, the admin flag and the customer flag. Before this the
  // dashboard layout made three or four sequential trips to the database on every
  // request, and every one of them crossed from the function region to the database.
  const { data: bundle, error: bundleError } = await supabase.rpc("session_bundle");
  if (bundleError) {
    // Never let a missing or failing bundle lock people out: fall back to the separate
    // reads this replaced. Slower, same answer.
    const { data: sellerRow, error: sellerError } = await supabase
      .from("sellers")
      .select("store_name, status")
      .eq("id", user.id)
      .maybeSingle();
    if (sellerError) return null;
    const fallbackAdmin = (await readAccess(supabase)).admin;
    const fallbackCustomer = !sellerRow && (await isCustomerUser(supabase, user.id));
    if (!sellerRow && !fallbackCustomer && !fallbackAdmin) return null;
    return {
      userId: user.id,
      email: user.email ?? "",
      storeName: sellerRow?.store_name ?? "",
      isAdmin: fallbackAdmin,
      ...(fallbackCustomer ? { isCustomer: true } : {}),
      ...(sellerRow?.status === "suspended" && !fallbackAdmin ? { suspended: true } : {}),
      ...(sellerRow?.status === "pending" && !fallbackAdmin ? { pending: true } : {}),
    };
  }

  const state = (bundle ?? {}) as {
    seller?: { store_name?: string | null; status?: string | null } | null;
    is_admin?: boolean;
    is_customer?: boolean;
  };
  const seller = state.seller ?? null;
  const isAdmin = state.is_admin === true;
  const isCustomer = !seller && state.is_customer === true;
  // Someone who came in through Google and has not chosen merchant or customer yet has no app session.
  if (!seller && !isCustomer && !isAdmin) return null;
  return {
    userId: user.id,
    email: user.email ?? "",
    storeName: seller?.store_name ?? "",
    isAdmin,
    ...(isCustomer ? { isCustomer: true } : {}),
    ...(seller?.status === "suspended" && !isAdmin ? { suspended: true } : {}),
    ...(seller?.status === "pending" && !isAdmin ? { pending: true } : {}),
  };
}



export async function isAdminAction(): Promise<AdminAccess> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { admin: false, mfa: "ok" };
  const access = await readAccess(supabase);
  if (!access.admin) return { admin: false, mfa: "ok" };
  // TOTP is mandatory for admins (owner decision, 2 Dec 2026): while enforcement is on,
  // only the token's own aal2 unlocks the panel — an unenrolled admin is sent to enrol,
  // an enrolled one to verify. With the switch off (break-glass), the emailed code path
  // is what admin_access.aal already reflects.
  if (access.totpEnforced) {
    if (access.jwtAal === "aal2") return { admin: true, mfa: "ok" };
    return access.totpEnrolled ? { admin: true, mfa: "required" } : { admin: true, mfa: "enroll" };
  }
  if (access.aal === "aal2") return { admin: true, mfa: "ok" };
  return { admin: true, mfa: "required" };
}

/** The MFA policy that applies to the signed-in admin: is TOTP enforced, and did they enrol. */
export async function adminMfaPolicyAction(): Promise<{ enforced: boolean; enrolled: boolean }> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { enforced: false, enrolled: false };
  const access = await readAccess(supabase);
  if (!access.admin) return { enforced: false, enrolled: false };
  return { enforced: access.totpEnforced, enrolled: access.totpEnrolled };
}

/** True when the signed-in admin already enrolled a verified authenticator (TOTP) factor. */
export async function adminTotpEnrolledAction(): Promise<boolean> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const access = await readAccess(supabase);
  if (!access.admin) return false;
  const { data } = await supabase.auth.mfa.listFactors();
  return Boolean(data?.totp?.some((factor) => factor.status === "verified"));
}

const CODE_ERRORS: Record<string, string> = {
  too_soon: "استنى حوالي دقيقة قبل ما تطلب كود جديد",
  too_many: "طلبت كودات كتير، جرب بعد ساعة",
};

/** Emails a one-time code to the signed-in admin for the current login session. */
export async function sendAdminCodeAction(): Promise<Result<null>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !user.email) return { ok: false, error: "يجب تسجيل الدخول" };
  const access = await readAccess(supabase);
  if (!access.admin) return { ok: false, error: "غير مسموح" };
  // Enforced TOTP closes the emailed path for good: the code cannot raise the token to aal2,
  // so sending one would only put a mail in the admin's inbox that can never unlock the panel.
  if (access.totpEnforced && access.totpEnrolled) return { ok: false, error: "كود البريد مقفول لما التحقق بخطوتين إجباري ومفعّل — استخدم تطبيق المصادقة" };
  if (!pepperAvailable() || !mailerConfigured()) return { ok: false, error: "إرسال كود البريد لسه مش مفعّل على الخادم" };
  const byClient = await enforceClientLimit("admin-code-send", 10, 60 * 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const byAccount = await enforceRateLimit("admin-code-send-acct", user.id, 6, 60 * 60 * 1000);
  if (!byAccount.ok) return tooMany(byAccount);

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const sid = sessionIdFromToken(session?.access_token);
  if (!sid) return { ok: false, error: "سجل دخول من جديد" };
  const code = newCode();
  const hash = hashCode(code, user.id, sid, process.env.ADMIN_CODE_PEPPER as string);
  const { data, error } = await supabase.rpc("admin_issue_email_code", { p_hash: hash });
  if (error) return { ok: false, error: "تعذر إرسال الكود" };
  if (data !== "ok") return { ok: false, error: CODE_ERRORS[String(data)] ?? "تعذر إرسال الكود" };
  const mail = codeMail(code, "admin");
  const sent = await sendMail(user.email, mail.subject, mail.text, process.env, mail.html, false, "code");
  if (!sent) return { ok: false, error: "تعذر إرسال البريد، جرب تاني بعد شوية" };
  return { ok: true, data: null };
}

export async function verifyAdminCodeAction(input: string): Promise<Result<null>> {
  const code = typeof input === "string" ? input.trim() : "";
  if (!/^\d{6}$/.test(code)) return { ok: false, error: "اكتب الكود المكوّن من 6 أرقام" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const access = await readAccess(supabase);
  if (!access.admin) return { ok: false, error: "غير مسموح" };
  // Same rule on the way back in: an emailed code cannot reach aal2, so it cannot sign an
  // enforced+enrolled admin in. Refusing here keeps both halves of the rule in one place.
  if (access.totpEnforced && access.totpEnrolled) return { ok: false, error: "كود البريد مقفول لما التحقق بخطوتين إجباري ومفعّل — استخدم تطبيق المصادقة" };
  if (!pepperAvailable()) return { ok: false, error: "التحقق بالبريد لسه مش مفعّل على الخادم" };
  const byClient = await enforceClientLimit("admin-code-verify", 20, 60 * 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const byAccount = await enforceRateLimit("admin-code-verify-acct", user.id, 15, 60 * 60 * 1000);
  if (!byAccount.ok) return tooMany(byAccount);
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const sid = sessionIdFromToken(session?.access_token);
  if (!sid) return { ok: false, error: "سجل دخول من جديد" };
  const { data, error } = await supabase.rpc("admin_verify_email_code", {
    p_hash: hashCode(code, user.id, sid, process.env.ADMIN_CODE_PEPPER as string),
  });
  if (error) return { ok: false, error: "تعذر التحقق" };
  if (data === "ok") return { ok: true, data: null };
  if (data === "expired") return { ok: false, error: "الكود انتهت صلاحيته، اطلب كود جديد" };
  if (data === "locked") return { ok: false, error: "محاولات كتير، اطلب كود جديد" };
  if (data === "no_code") return { ok: false, error: "اطلب كود الأول" };
  return { ok: false, error: "الكود غير صحيح" };
}

/** Admin authenticator steps run on the server so the session cookie can stay HttpOnly. */
export async function mfaHasVerifiedFactorAction(): Promise<boolean> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data } = await supabase.auth.mfa.listFactors();
  return (data?.totp ?? []).some((factor) => factor.status === "verified");
}

export async function mfaEnrollAction(): Promise<Result<{ id: string; qr: string; secret: string }>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp" });
  if (error || !data) return { ok: false, error: "تعذر بدء التفعيل، جرب تاني" };
  return { ok: true, data: { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret } };
}

export async function mfaVerifyAction(factorId: string, code: string): Promise<Result<null>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  let id = typeof factorId === "string" ? factorId : "";
  if (!id) {
    const { data: factors } = await supabase.auth.mfa.listFactors();
    id = (factors?.totp ?? []).find((factor) => factor.status === "verified")?.id ?? "";
  }
  if (!id) return { ok: false, error: "مفيش عامل تحقق مفعّل، ابدأ التفعيل الأول" };
  const clean = String(code ?? "").trim();
  if (!/^\d{6}$/.test(clean)) return { ok: false, error: "الكود غير صحيح أو منتهي، جرب كود جديد" };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: id, code: clean });
  if (error) return { ok: false, error: "الكود غير صحيح أو منتهي، جرب كود جديد" };
  return { ok: true, data: null };
}

/** Records a successful authenticator sign-in in the admin audit log (0142). Runs on the
 *  request that carries the new aal2 token, and the database refuses unless the token's own
 *  claim is aal2, so a rejected code never writes a row. One row per auth session. */
export async function recordTotpSignInAction(): Promise<Result<null>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { error } = await supabase.rpc("admin_record_totp_signin");
  if (error) return { ok: false, error: "تعذر تسجيل الدخول في السجل" };
  return { ok: true, data: null };
}
