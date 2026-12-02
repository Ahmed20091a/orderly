"use server";

import { revalidatePath } from "next/cache";
import { timingSafeEqual } from "node:crypto";
import {
  bootstrapTokenSchema,
  platformSettingsSchema,
  sellerStatusSchema,
  uuidSchema,
} from "@/lib/validation";
import { enforceClientLimit, enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { serviceRpc, supabaseServer } from "@/lib/supabase/server";
import { DEFAULT_SETTINGS } from "@/lib/config";
import type {
  AdminSeller,
  AdminStats,
  AuditEntry,
  OrderStatus,
  PlatformSettings,
  Result,
} from "@/lib/types";
import type { Database } from "@/lib/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Admin Server Actions.
 *
 * Every action runs as the SIGNED-IN USER, never as the service role. The server
 * check in requireAdmin() is only the first layer: each RPC below calls
 * assert_admin_aal2() inside the database (admin membership + aal2 from the JWT),
 * so a missing or wrong check here cannot open the door. The service role is used
 * once in this file, for claim_first_admin, and only through serviceRpc.
 */
type AdminContext = {
  user: SupabaseClient<Database>;
  actorId: string;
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

  return { user: supabase, actorId: user.id };
}

function translateAdminError(message: string) {
  if (message.includes("totp_enrollment_required"))
    return "لازم تفعّل التحقق بخطوتين لحساب الإدارة قبل أي عملية إدارية";
  if (message.includes("mfa_required")) return "أكمل خطوة التحقق بخطوتين قبل أي عملية إدارية";
  if (message.includes("forbidden")) return "غير مصرح لك بالعملية دي";
  if (message.includes("not_authenticated")) return "يجب تسجيل الدخول";
  if (message.includes("invalid_settings")) return "إعدادات غير صالحة";
  if (message.includes("seller_not_found")) return "البائع غير موجود";
  return "تعذر تنفيذ العملية، جرب تاني";
}

type AuditRow = Database["public"]["Functions"]["admin_audit_log"]["Returns"][number];

function mapAudit(row: AuditRow): AuditEntry {
  return {
    id: String(row.id),
    action: row.action,
    actorEmail: row.actor_email ?? "",
    targetType: row.target_type ?? "",
    targetId: row.target_id,
    details: (row.details ?? null) as Record<string, unknown> | null,
    createdAt: row.created_at,
  };
}

const ORDER_STATUSES: OrderStatus[] = [
  "new",
  "confirmed",
  "preparing",
  "shipped",
  "delivered",
  "cancelled",
  "returned",
];

export async function adminStatsAction(): Promise<Result<AdminStats>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const [stats, audit] = await Promise.all([
    ctx.user.rpc("admin_stats"),
    ctx.user.rpc("admin_audit_log", { p_limit: 6 }),
  ]);
  if (stats.error || !stats.data) return { ok: false, error: translateAdminError(stats.error?.message ?? "") };

  const raw = stats.data as {
    sellers: { total: number; active: number; suspended: number };
    orders: { total: number; thisMonth: number; byStatus: Partial<Record<OrderStatus, number>> };
  };
  const byStatus = {} as Record<OrderStatus, number>;
  for (const status of ORDER_STATUSES) byStatus[status] = Number(raw.orders.byStatus?.[status] ?? 0);

  return {
    ok: true,
    data: {
      sellers: {
        total: Number(raw.sellers.total),
        active: Number(raw.sellers.active),
        suspended: Number(raw.sellers.suspended),
      },
      orders: { total: Number(raw.orders.total), thisMonth: Number(raw.orders.thisMonth), byStatus },
      recentAudit: (audit.data ?? []).map(mapAudit),
    },
  };
}

export async function adminListSellersAction(): Promise<Result<AdminSeller[]>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const { data, error } = await ctx.user.rpc("admin_list_sellers");
  if (error || !data) return { ok: false, error: "تعذر تحميل قائمة البائعين" };

  return {
    ok: true,
    data: data.map((seller) => ({
      id: seller.id,
      storeName: seller.store_name,
      ownerName: seller.owner_name,
      email: seller.email,
      phone: seller.phone,
      status: seller.status,
      createdAt: seller.created_at,
      ordersCount: Number(seller.orders_count),
      lastOrderAt: seller.last_order_at,
    })),
  };
}

export async function adminSetSellerStatusAction(id: string, status: string): Promise<Result<null>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const idCheck = uuidSchema.safeParse(id);
  if (!idCheck.success) return { ok: false, error: "معرّف البائع غير صالح" };

  const parsed = sellerStatusSchema.safeParse({ status });
  if (!parsed.success) return { ok: false, error: "حالة غير صالحة" };

  const { error } = await ctx.user.rpc("admin_set_seller_status", {
    p_seller_id: id,
    p_status: parsed.data.status,
  });
  if (error) return { ok: false, error: translateAdminError(error.message) };

  revalidatePath("/admin/sellers");
  return { ok: true, data: null };
}

export async function adminUpdateSettingsAction(
  patch: PlatformSettings,
): Promise<Result<PlatformSettings>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const parsed = platformSettingsSchema.safeParse(patch);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" };
  }

  const { error } = await ctx.user.rpc("admin_update_settings", {
    p_settings: parsed.data as Database["public"]["Functions"]["admin_update_settings"]["Args"]["p_settings"],
  });
  if (error) return { ok: false, error: translateAdminError(error.message) };

  revalidatePath("/admin/settings");
  revalidatePath("/");
  return { ok: true, data: parsed.data };
}

export async function adminAuditLogAction(): Promise<Result<AuditEntry[]>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const { data, error } = await ctx.user.rpc("admin_audit_log", { p_limit: 200 });
  if (error || !data) return { ok: false, error: "تعذر تحميل سجل العمليات" };
  return { ok: true, data: data.map(mapAudit) };
}

export async function adminGetSettingsAction(): Promise<Result<PlatformSettings>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const { data, error } = await ctx.user.rpc("admin_get_settings");
  if (error) return { ok: false, error: translateAdminError(error.message) };
  return { ok: true, data: { ...DEFAULT_SETTINGS, ...((data ?? {}) as Partial<PlatformSettings>) } };
}

/**
 * Creates the first admin account.
 * Locked by: a server-side bootstrap token (constant-time compare), rate limits
 * that a spoofed header cannot dodge (a global bucket plus a per-client one), and
 * claim_first_admin(), which is atomic: an advisory lock plus a unique index
 * guarantee that two concurrent requests produce at most one admin.
 */
export async function claimAdminAction(token: string): Promise<Result<null>> {
  const globalLimit = await enforceRateLimit("admin-bootstrap", "global", 20, 60 * 60 * 1000);
  if (!globalLimit.ok) return tooMany(globalLimit);
  const clientLimit = await enforceClientLimit("admin-bootstrap", 5, 60 * 60 * 1000);
  if (!clientLimit.ok) return tooMany(clientLimit);

  const parsed = bootstrapTokenSchema.safeParse(token);
  if (!parsed.success) return { ok: false, error: "رمز التهيئة غير صالح" };

  const expected = process.env.ADMIN_BOOTSTRAP_TOKEN ?? "";
  if (expected.length < 24) {
    return { ok: false, error: "التهيئة مقفولة: ADMIN_BOOTSTRAP_TOKEN مش مضبوط على السيرفر" };
  }

  const given = Buffer.from(parsed.data);
  const secret = Buffer.from(expected);
  if (given.length !== secret.length || !timingSafeEqual(given, secret)) {
    return { ok: false, error: "رمز التهيئة غير صحيح" };
  }

  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "سجّل الدخول بالحساب اللي هيبقى أدمن أولًا" };

  const { data: claimed, error } = await serviceRpc("claim_first_admin", { p_user_id: user.id });
  if (error) return { ok: false, error: "تعذر إنشاء حساب الإدارة" };
  if (claimed !== true) {
    return { ok: false, error: "في حساب إدارة مسجل بالفعل، التهيئة مقفولة نهائيًا" };
  }

  revalidatePath("/admin");
  return { ok: true, data: null };
}
