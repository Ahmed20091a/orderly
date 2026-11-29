"use server";

import { revalidatePath } from "next/cache";
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  updatePasswordSchema,
} from "@/lib/validation";
import { supabaseServer } from "@/lib/supabase/server";
import { enforceClientLimit, enforceRateLimit, tooMany } from "@/lib/rate-limit";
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
  const state = (data ?? {}) as { admin?: boolean; aal?: string };
  return { admin: state.admin === true, aal: state.aal ?? "aal1" };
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

  const limited = await limitSensitive("signup", parsed.data.email, 5, 3, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);

  const supabase = await supabaseServer();
  const { email, password, storeName, ownerName, phone } = parsed.data;

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    // Read by the handle_new_user trigger, which creates the seller row.
    options: {
      data: { store_name: storeName, owner_name: ownerName, phone },
      emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/auth/confirm`,
    },
  });
  if (error) return { ok: false, error: translate(error.message) };
  if (!data.user) return { ok: false, error: "تعذر إنشاء الحساب" };

  // The seller row is created inside the database by the handle_new_user trigger,
  // from the three profile fields above. If that insert fails the signup itself
  // fails, so no account exists without a seller row. Nothing here needs the
  // service role.

  if (!data.session) {
    return {
      ok: true,
      data: {
        userId: data.user.id,
        email,
        storeName,
        isAdmin: false,
        pendingConfirmation: true,
      },
    };
  }

  revalidatePath("/dashboard");
  return { ok: true, data: { userId: data.user.id, email, storeName, isAdmin: false } };
}

export async function signInAction(email: string, password: string): Promise<Result<Session>> {
  const parsed = loginSchema.safeParse({ email, password });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const limited = await limitSensitive("signin", parsed.data.email, 8, 10, 15 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) return { ok: false, error: translate(error?.message ?? "") };

  const { data: seller } = await supabase
    .from("sellers")
    .select("store_name")
    .eq("id", data.user.id)
    .maybeSingle();

  const isAdmin = (await readAccess(supabase)).admin;
  const isCustomer = !seller && (await isCustomerUser(supabase, data.user.id));

  return {
    ok: true,
    data: {
      userId: data.user.id,
      email: data.user.email ?? parsed.data.email,
      storeName: seller?.store_name ?? "",
      isAdmin,
      ...(isCustomer ? { isCustomer: true } : {}),
    },
  };
}

export async function signOutAction(): Promise<void> {
  const supabase = await supabaseServer();
  await supabase.auth.signOut();
  revalidatePath("/");
}

export async function requestPasswordResetAction(email: string): Promise<Result<null>> {
  const parsed = forgotPasswordSchema.safeParse({ email });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const limited = await limitSensitive("reset", parsed.data.email, 5, 3, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);

  const supabase = await supabaseServer();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/reset-password`,
  });
  if (error) return { ok: false, error: translate(error.message) };
  return { ok: true, data: null };
}

export async function updatePasswordAction(password: string): Promise<Result<null>> {
  const parsed = updatePasswordSchema.safeParse({ password });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { ok: false, error: translate(error.message) };
  return { ok: true, data: null };
}

export async function getSessionAction(): Promise<Session | null> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: seller } = await supabase
    .from("sellers")
    .select("store_name")
    .eq("id", user.id)
    .maybeSingle();

  return {
    userId: user.id,
    email: user.email ?? "",
    storeName: seller?.store_name ?? "",
    isAdmin: (await readAccess(supabase)).admin,
    ...(!seller && (await isCustomerUser(supabase, user.id)) ? { isCustomer: true } : {}),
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
  if (access.aal === "aal2") return { admin: true, mfa: "ok" };

  const { data: factors } = await supabase.auth.mfa.listFactors();
  const verified = (factors?.totp ?? []).filter((factor) => factor.status === "verified");
  return { admin: true, mfa: verified.length === 0 ? "enroll" : "required" };
}

export async function resendConfirmationAction(email: string): Promise<Result<null>> {
  const parsed = forgotPasswordSchema.safeParse({ email });
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const limited = await limitSensitive("resend", parsed.data.email, 5, 2, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const supabase = await supabaseServer();
  await supabase.auth.resend({
    type: "signup",
    email: parsed.data.email,
    options: { emailRedirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/auth/confirm` },
  });
  // Same answer whether or not the address exists.
  return { ok: true, data: null };
}
