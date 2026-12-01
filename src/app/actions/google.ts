"use server";

import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { ROLE_COOKIE } from "@/lib/role-hint";
import { INTENT_COOKIE, INTENT_MAX_AGE, signIntent } from "@/lib/google-intent";
import { enforceClientLimit, enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { pepperAvailable } from "@/lib/admin-code";
import { serviceRpc, supabaseServer } from "@/lib/supabase/server";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };
const cookieBase = { path: "/", httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production" };

const startSchema = z.object({ type: z.enum(["seller", "customer"]), mode: z.enum(["login", "register"]) });

/** Starts Google sign-in. The page the person is on decides the account type, and that choice travels in a signed single-use cookie. */
export async function startGoogleAction(input: unknown): Promise<Result<{ url: string }>> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "طلب غير صالح" };
  if (!pepperAvailable()) return { ok: false, error: "الدخول بجوجل لسه مش مفعّل" };
  const limited = await enforceClientLimit("google-start", 20, 15 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/auth/callback`, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
  });
  if (error || !data.url) return { ok: false, error: "تعذر بدء الدخول بجوجل، جرب تاني" };
  const nonce = randomBytes(16).toString("hex");
  const stored = await serviceRpc("google_new_nonce", { p_nonce: nonce, p_ttl_seconds: INTENT_MAX_AGE });
  if (stored.error) return { ok: false, error: "تعذر بدء الدخول بجوجل، جرب تاني" };
  (await cookies()).set(INTENT_COOKIE, signIntent(parsed.data.type, parsed.data.mode, nonce), { ...cookieBase, maxAge: INTENT_MAX_AGE });
  return { ok: true, data: { url: data.url } };
}

const completeSchema = z.object({
  type: z.enum(["seller", "customer"]),
  name: z.string().trim().min(2, "الاسم مطلوب").max(80),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
});

/** A new Google user picks merchant or customer. This is the only way such a user gets a profile. */
export async function completeGoogleProfileAction(input: unknown): Promise<Result<{ type: "seller" | "customer" }>> {
  const parsed = completeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "راجع البيانات" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "سجّل دخول بجوجل الأول" };
  const limited = await enforceRateLimit("google-complete", user.id, 10, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const done = await serviceRpc("complete_google_profile", { p_user: user.id, p_type: parsed.data.type, p_name: parsed.data.name, p_phone: parsed.data.phone ?? "" });
  if (done.data === "has_profile") return { ok: false, error: "الحساب ده ليه نوع بالفعل ومينفعش يتغير" };
  if (done.data !== "ok") return { ok: false, error: "تعذر إنشاء الحساب. تأكد إن بريد جوجل متأكد منه." };
  (await cookies()).set(ROLE_COOKIE, parsed.data.type, { ...cookieBase, maxAge: 60 * 60 * 24 * 7 });
  return { ok: true, data: { type: parsed.data.type } };
}
