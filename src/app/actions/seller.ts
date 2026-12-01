"use server";

import { revalidatePath } from "next/cache";
import { sellerSettingsSchema } from "@/lib/validation";
import { supabaseServer } from "@/lib/supabase/server";
import { mapSeller } from "@/lib/api/map";
import { DEFAULT_SETTINGS } from "@/lib/config";
import type { PlatformSettings, Result, Seller } from "@/lib/types";

export async function getSellerAction(): Promise<Result<Seller>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };

  const { data, error } = await supabase.from("sellers").select().eq("id", user.id).maybeSingle();
  if (error || !data) return { ok: false, error: "تعذر تحميل بيانات المتجر" };
  return { ok: true, data: mapSeller(data, user.email ?? "") };
}

export async function updateSellerAction(patch: {
  storeName: string;
  ownerName: string;
  phone: string;
  whatsapp: string;
  currency: string;
  showContactOnTracking: boolean;
}): Promise<Result<Seller>> {
  const parsed = sellerSettingsSchema.safeParse(patch);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" };
  }

  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };

  const { data, error } = await supabase
    .from("sellers")
    .update({
      store_name: parsed.data.storeName,
      owner_name: parsed.data.ownerName,
      phone: parsed.data.phone,
      whatsapp: parsed.data.whatsapp || parsed.data.phone,
      currency: parsed.data.currency,
      show_contact_on_tracking: parsed.data.showContactOnTracking,
      updated_at: new Date().toISOString(),
    })
    .eq("id", user.id)
    .select()
    .single();

  if (error || !data) return { ok: false, error: "تعذر حفظ الإعدادات" };

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/settings");
  return { ok: true, data: mapSeller(data, user.email ?? "") };
}

export async function getPlatformSettingsAction(): Promise<PlatformSettings> {
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("platform_settings_public")
    .select("value")
    .eq("key", "platform")
    .maybeSingle();

  const value = (data?.value ?? {}) as Partial<PlatformSettings>;
  return { ...DEFAULT_SETTINGS, ...value };
}
