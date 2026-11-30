"use server";

import { randomBytes } from "node:crypto";
import { z } from "zod";
import { seal, sealingAvailable } from "@/lib/gateways/seal";
import { isPlatformId } from "@/lib/platforms/orders";
import { enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { serviceRpc, supabaseServer } from "@/lib/supabase/server";
import type { Result } from "@/lib/types";

const LOGIN = "يجب تسجيل الدخول";
export interface PlatformConnection {
  platform: string;
  url: string;
  enabled: boolean;
  lastEventAt: string | null;
  hasSecret: boolean;
}

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
const connectSchema = z.object({
  platform: z.string().refine(isPlatformId, "منصة غير مدعومة"),
  // null = only create the web address; a value = save the store's secret (kept sealed, never shown again)
  secret: z.string().trim().min(8, "السر قصير").max(200, "السر طويل").nullable(),
});

export async function listConnectionsAction(): Promise<Result<PlatformConnection[]>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: LOGIN };
  const { data, error } = await supabase.rpc("list_platform_connections");
  if (error) return { ok: false, error: "تعذر تحميل الربط" };
  return {
    ok: true,
    data: (data ?? []).map((r) => ({
      platform: r.platform,
      url: `${siteUrl()}/api/webhooks/orders/${r.platform}/${r.token}`,
      enabled: r.enabled,
      lastEventAt: r.last_event_at,
      hasSecret: true,
    })),
  };
}

export async function connectPlatformAction(input: unknown): Promise<Result<true>> {
  const parsed = connectSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: LOGIN };
  const limited = await enforceRateLimit("platform-connect", user.id, 20, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  if (!sealingAvailable()) return { ok: false, error: "الربط غير متاح دلوقتي" };
  const { data: existing } = await supabase.rpc("list_platform_connections");
  const current = (existing ?? []).find((r) => r.platform === parsed.data.platform);
  // the web address stays the same when the secret is saved later
  const token = current?.token ?? randomBytes(16).toString("hex");
  if (parsed.data.secret === null && current) return { ok: true, data: true };
  const secret = parsed.data.secret ?? randomBytes(24).toString("hex");
  const sealed = seal(`platform:${parsed.data.platform}`, { secret });
  if (!sealed) return { ok: false, error: "الربط غير متاح دلوقتي" };
  const { error } = await serviceRpc("save_platform_connection", { p_seller: user.id, p_platform: parsed.data.platform, p_token: token, p_sealed: sealed });
  if (error) return { ok: false, error: "تعذر حفظ الربط، جرب تاني" };
  return { ok: true, data: true };
}

export async function removeConnectionAction(platform: unknown): Promise<Result<true>> {
  if (typeof platform !== "string" || !isPlatformId(platform)) return { ok: false, error: "منصة غير مدعومة" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: LOGIN };
  const limited = await enforceRateLimit("platform-connect", user.id, 20, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const { error } = await supabase.rpc("remove_platform_connection", { p_platform: platform });
  if (error) return { ok: false, error: "تعذر الحذف" };
  return { ok: true, data: true };
}
