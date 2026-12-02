"use server";

import { supabaseServer, serviceRpc } from "@/lib/supabase/server";
import { enforceClientLimit, enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { storeSlugSchema, uuidSchema } from "@/lib/validation";
import type { Result } from "@/lib/types";

export type FeedbackRow = {
  id: string;
  created_at: string;
  body: string;
  rating: number | null;
  kind: "visitor" | "customer";
  name: string;
  store_slug: string;
  read_at: string | null;
  archived_at: string | null;
};

/** Visitor-facing feedback box: one short message plus an optional star rating.
 * Returns the row id and its one-time rating token; the token stays in the
 * submitter's own session (component state, never persisted) and is the only
 * way to rate that row. */
export async function submitFeedbackAction(input: unknown): Promise<Result<{ id: string; token: string }>> {
  const src = (input ?? {}) as Record<string, unknown>;
  const body = String(src.body ?? "").replace(/[\x00-\x08\x0b-\x1f]/g, "").trim().slice(0, 2000);
  if (body.length < 3) return { ok: false, error: "اكتب رأيك الأول" };
  const ratingNum = Number(src.rating);
  const rating = Number.isInteger(ratingNum) && ratingNum >= 1 && ratingNum <= 5 ? ratingNum : null;
  const kind = src.kind === "customer" ? "customer" : "visitor";
  const name = String(src.name ?? "").replace(/[<>"'`]/g, "").trim().slice(0, 60);
  const storeSlug = String(src.storeSlug ?? "").replace(/[^a-z0-9-]/gi, "").toLowerCase().slice(0, 60);
  const limited = await enforceClientLimit("feedback-ip", 5, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const { data, error } = await serviceRpc("submit_feedback_v2", { p_body: body, p_rating: rating, p_kind: kind, p_name: name, p_store_slug: storeSlug });
  const row = Array.isArray(data) ? data[0] : null;
  if (error || !row || typeof row.id !== "string" || typeof row.rating_token !== "string") return { ok: false, error: "تعذر إرسال رأيك، جرّب تاني" };
  return { ok: true, data: { id: row.id, token: row.rating_token } };
}

// No row id here on purpose: feedback ids never leave the server for public display.
export type StoreReview = {
  created_at: string;
  body: string;
  rating: number | null;
  name: string;
};

/** Public store page: recent non-archived customer reviews for one store. */
export async function getStoreReviewsAction(slug: string): Promise<Result<StoreReview[]>> {
  const parsed = storeSlugSchema.safeParse(slug);
  if (!parsed.success) return { ok: true, data: [] };
  const limited = await enforceClientLimit("store-read", 60, 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const { data, error } = await serviceRpc("store_reviews", { p_slug: parsed.data });
  if (error || !Array.isArray(data)) return { ok: false, error: "تعذر تحميل الآراء" };
  const rows = data as { id?: unknown; created_at?: unknown; body?: unknown; rating?: unknown; name?: unknown }[];
  return {
    ok: true,
    data: rows.map((r) => ({
      created_at: String(r.created_at ?? ""),
      body: String(r.body ?? ""),
      rating: Number.isInteger(Number(r.rating)) && Number(r.rating) >= 1 && Number(r.rating) <= 5 ? Number(r.rating) : null,
      name: String(r.name ?? "").trim(),
    })),
  };
}

export async function rateFeedbackAction(id: string, token: string, rating: number): Promise<Result<Record<string, never>>> {
  const parsed = uuidSchema.safeParse(id);
  const ratingNum = Number(rating);
  if (!parsed.success || !/^[0-9a-f]{48}$/.test(token) || !Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 5) return { ok: false, error: "بيانات غير صالحة" };
  const limited = await enforceClientLimit("feedback-ip", 5, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const { data, error } = await serviceRpc("rate_feedback", { p_id: parsed.data, p_rating: ratingNum, p_token: token });
  if (error || data !== true) return { ok: false, error: "تعذر حفظ التقييم، جرّب تاني" };
  return { ok: true, data: {} };
}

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

export async function adminListFeedbackAction(): Promise<Result<{ items: FeedbackRow[] }>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };
  const { data, error } = await ctx.user.rpc("admin_list_feedback");
  if (error) return { ok: false, error: "تعذر تحميل الآراء" };
  return { ok: true, data: { items: (data ?? []) as FeedbackRow[] } };
}

export async function adminSetFeedbackStateAction(id: string, action: "read" | "unread" | "archive" | "unarchive"): Promise<Result<Record<string, never>>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "بيانات غير صالحة" };
  const { error } = await ctx.user.rpc("admin_set_feedback_state", { p_id: parsed.data, p_action: action });
  if (error) return { ok: false, error: "تعذر حفظ الحالة" };
  return { ok: true, data: {} };
}
