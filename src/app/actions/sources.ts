"use server";

import { z } from "zod";
import { enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { supabaseServer } from "@/lib/supabase/server";
import type { Result } from "@/lib/types";

export const SOURCE_PLATFORMS = ["unset", "shopify", "woocommerce", "easyorders", "qumra", "other", "social"] as const;
export type SourcePlatform = (typeof SOURCE_PLATFORMS)[number];
export type SourceState = { platform: SourcePlatform; step: number; skipped: boolean; done: boolean } | null;

const stepSchema = z.object({
  platform: z.enum(SOURCE_PLATFORMS),
  step: z.number().int().min(1).max(4),
  skipped: z.boolean(),
  done: z.boolean(),
});
const requestSchema = z.object({ name: z.string().trim().min(2, "اكتب اسم المنصة").max(60, "الاسم طويل") });

export async function getSourceStateAction(): Promise<Result<SourceState>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { data, error } = await supabase.from("seller_sources").select("platform, step, skipped, done").maybeSingle();
  if (error) return { ok: false, error: "تعذر تحميل الإعداد" };
  if (!data) return { ok: true, data: null };
  return { ok: true, data: { platform: data.platform as SourcePlatform, step: data.step, skipped: data.skipped, done: data.done } };
}

export async function saveSourceStepAction(input: unknown): Promise<Result<true>> {
  const parsed = stepSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "بيانات غير صالحة" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const limited = await enforceRateLimit("source-step", user.id, 60, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const { error } = await supabase.rpc("save_source_step", {
    p_platform: parsed.data.platform,
    p_step: parsed.data.step,
    p_skipped: parsed.data.skipped,
    p_done: parsed.data.done,
  });
  if (error) return { ok: false, error: "تعذر الحفظ، جرب تاني" };
  return { ok: true, data: true };
}

export async function requestPlatformAction(input: unknown): Promise<Result<true>> {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const limited = await enforceRateLimit("platform-request", user.id, 10, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const { data, error } = await supabase.rpc("request_platform", { p_name: parsed.data.name });
  if (error) return { ok: false, error: "تعذر الإرسال، جرب تاني" };
  if (data === "rate_limited") return { ok: false, error: "وصلت الحد اليومي لطلبات المنصات، جرب بكرة" };
  if (data !== "ok") return { ok: false, error: "اكتب اسم المنصة" };
  return { ok: true, data: true };
}
