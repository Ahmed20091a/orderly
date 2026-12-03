"use server";

import { z } from "zod";
import { seal, sealingAvailable } from "@/lib/gateways/seal";
import { syncShopify } from "@/lib/platforms/pull-sync";
import { fetchShopifyOrders, normalizeShopHost } from "@/lib/platforms/shopify-pull";
import { enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { serviceRpc, supabaseServer } from "@/lib/supabase/server";
import type { Result } from "@/lib/types";

const LOGIN = "يجب تسجيل الدخول";
export interface PullState {
  platform: string;
  host: string;
  lastSyncAt: string | null;
  lastStatus: string | null;
}

const schema = z.object({
  host: z.string().trim().min(2).max(120),
  token: z.string().trim().min(10, "المفتاح قصير").max(200, "المفتاح طويل").regex(/^[A-Za-z0-9_-]+$/, "المفتاح غير صالح"),
});

async function currentUser() {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

export async function listPullAction(): Promise<Result<PullState[]>> {
  const { supabase, user } = await currentUser();
  if (!user) return { ok: false, error: LOGIN };
  const { data, error } = await supabase.rpc("list_platform_pull");
  if (error) return { ok: false, error: "تعذر تحميل البيانات" };
  return { ok: true, data: (data ?? []).map((r) => ({ platform: r.platform, host: r.host, lastSyncAt: r.last_sync_at, lastStatus: r.last_status })) };
}

/** Saves the store address and the Admin API token (sealed). The token is checked once against the store before it is kept. */
export async function connectShopifyPullAction(input: unknown): Promise<Result<true>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" };
  const host = normalizeShopHost(parsed.data.host);
  if (!host) return { ok: false, error: "اكتب عنوان المتجر بالشكل name.myshopify.com" };
  const { user } = await currentUser();
  if (!user) return { ok: false, error: LOGIN };
  const limited = await enforceRateLimit("platform-pull-connect", user.id, 10, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  if (!sealingAvailable()) return { ok: false, error: "الربط غير متاح دلوقتي" };
  // probe with a 30-day lookback: a store that hides customer data only denies it when real orders are read, so a "from now" probe would pass and the failure would surface at the first real sync instead of here
  const probe = await fetchShopifyOrders(host, parsed.data.token, new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), undefined, 0, 1);
  if (!probe.ok && probe.reason === "pii") return { ok: false, error: "المتجر مش بيسمح بقراءة بيانات العملاء (الاسم والتليفون والعنوان)، وبدونها مش هينفع سحب الطلبات. فعّل صلاحية read_customers وتأكد إن باقة المتجر بتسمح ببيانات العملاء" };
  if (!probe.ok) return { ok: false, error: probe.reason === "auth" ? "المفتاح مش مقبول من المتجر، اتأكد إنه بصلاحية قراءة الطلبات" : "تعذر الوصول للمتجر، جرب تاني" };
  const sealed = seal("platform-pull:shopify", { token: parsed.data.token });
  if (!sealed) return { ok: false, error: "الربط غير متاح دلوقتي" };
  const { error } = await serviceRpc("save_platform_pull", { p_seller: user.id, p_platform: "shopify", p_host: host, p_sealed: sealed });
  if (error) return { ok: false, error: /connection_disabled/.test(error.message ?? "") ? "ربط المتجر ده متوقف عندك. فعّله من إعدادات الربط الأول وبعدها اربط تاني" : "تعذر حفظ الربط، جرب تاني" };
  return { ok: true, data: true };
}

export async function syncNowAction(): Promise<Result<{ created: number; duplicate: number; skipped: number }>> {
  const { user } = await currentUser();
  if (!user) return { ok: false, error: LOGIN };
  const limited = await enforceRateLimit("platform-pull-sync", user.id, 6, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const r = await syncShopify(user.id);
  if (r.status === "missing") return { ok: false, error: "اربط متجرك الأول" };
  if (r.status === "pii") return { ok: false, error: "المتجر مش بيسمح بقراءة بيانات العملاء، فعّل صلاحية read_customers وتأكد إن باقة المتجر بتسمح ببيانات العملاء" };
  if (r.status === "auth") return { ok: false, error: "المتجر رفض المفتاح، اربطه من جديد" };
  if (r.status === "limit") return { ok: false, error: "وصلت للحد اليومي للطلبات المستوردة" };
  if (r.status === "plan") return { ok: false, error: "وصلت لحد طلبات باقتك الشهر ده. الطلبات الباقية هتتسحب تلقائي أول ما الحد يتجدد أو ترقّي باقتك" };
  if (r.status === "throttled") return { ok: false, error: "شوبيفاي طلب نستنى شوية، جرب بعد دقايق" };
  if (r.status === "unavailable") return { ok: false, error: "المتجر مش متاح عند شوبيفاي دلوقتي (موقوف أو مقفول)، اتأكد من حالته في شوبيفاي" };
  if (r.status === "network") return { ok: false, error: "مفيش رد من شوبيفاي في الوقت المناسب، جرب تاني" };
  if (r.status === "bad_response") return { ok: false, error: "شوبيفاي رجّع رد مش مفهوم، جرب تاني بعد شوية" };
  if (r.status === "error") return { ok: false, error: "تعذر التحديث، جرب تاني" };
  return { ok: true, data: { created: r.created, duplicate: r.duplicate, skipped: r.rejected } };
}
