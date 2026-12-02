"use server";

import { supabaseServer } from "@/lib/supabase/server";
import { enforceRateLimit, tooMany } from "@/lib/rate-limit";
import type { AdminOrderLookup, ReplacementReason, Result } from "@/lib/types";

/**
 * Admin free-replacement actions. Same access model as admin-help.ts: the check here is
 * only the first layer; both RPCs run assert_admin_aal2() inside the database. Nothing
 * in this file uses the service role.
 */
type AdminContext = {
  user: Awaited<ReturnType<typeof supabaseServer>>;
};

async function requireAdmin(): Promise<{ error: string; code?: string } | AdminContext> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "يجب تسجيل الدخول" };

  const { data: access } = await supabase.rpc("admin_access");
  const state = (access ?? {}) as { admin?: boolean; aal?: string; jwt_aal?: string; totp_enforced?: boolean; totp_enrolled?: boolean };
  if (!state.admin) return { error: "غير مصرح لك بالدخول للوحة الإدارة" };

  // While TOTP enforcement is on, only the token\'s own aal2 counts — the emailed code is not enough.
  const effectiveAal = state.totp_enforced ? state.jwt_aal ?? "aal1" : state.aal;
  if (effectiveAal !== "aal2") {
    let enrolled = state.totp_enrolled;
    if (enrolled === undefined) {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      enrolled = (factors?.totp ?? []).some((factor) => factor.status === "verified");
    }
    if (!enrolled) {
      return {
        error: "لازم تفعّل التحقق بخطوتين لحساب الإدارة قبل أي عملية إدارية",
        code: "mfa_enroll",
      };
    }
    return { error: "أكمل خطوة التحقق بخطوتين قبل أي عملية إدارية", code: "mfa_required" };
  }

  const limited = await enforceRateLimit("admin-action", user.id, 120, 60 * 1000);
  if (!limited.ok) return tooMany(limited);

  return { user: supabase };
}

function translateError(message: string): string {
  if (message.includes("invalid_code")) return "كود التتبع غير صحيح";
  if (message.includes("order_not_found")) return "مفيش طلب بالكود ده";
  if (message.includes("code_too_short")) return "الكود قصير، اكتب أكتر";
  if (message.includes("already_replacement")) return "ده طلب بديل بالفعل، اعمل البديل من الطلب الأصلي";
  if (message.includes("order_not_accepted")) return "الطلب لسه تحت المراجعة أو مرفوض";
  if (message.includes("already_replaced")) return "الطلب ده له بديل بالفعل";
  if (message.includes("invalid_reason")) return "اختار سبب";
  return "حصلت مشكلة، جرب تاني";
}

export async function lookupOrderAction(code: string): Promise<Result<AdminOrderLookup>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const clean = code.trim().toLowerCase();
  if (!/^[0-9a-f]{8,48}$/.test(clean)) return { ok: false, error: "كود التتبع غير صحيح" };

  const { data, error } = await ctx.user.rpc("admin_lookup_order", { p_code: clean });
  if (error) return { ok: false, error: translateError(error.message) };
  return { ok: true, data: data as unknown as AdminOrderLookup };
}

export async function createReplacementAction(code: string, reason: ReplacementReason): Promise<Result<{ publicId: string }>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const clean = code.trim().toLowerCase();
  if (!/^[0-9a-f]{8,48}$/.test(clean)) return { ok: false, error: "كود التتبع غير صحيح" };

  const { data, error } = await ctx.user.rpc("admin_create_replacement", { p_code: clean, p_reason: reason });
  if (error) return { ok: false, error: translateError(error.message) };
  return { ok: true, data: data as unknown as { publicId: string } };
}
