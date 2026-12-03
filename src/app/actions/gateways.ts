"use server";

import { createHash } from "node:crypto";
import { supabaseServer, serviceRpc } from "@/lib/supabase/server";
import { unsealGatewaySecrets } from "@/lib/gateways/validate";
import { enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { sanitizeConfig } from "@/lib/pricing";
import { EMPTY_GATEWAY, GATEWAY_IDS, GATEWAYS, isGatewayId, type GatewayId, type GatewayMode, type GatewayState } from "@/lib/gateways/catalog";
import { normalizeIntegrationIds } from "@/lib/integration-ids";
import type { Json } from "@/lib/supabase/types";
import type { Result } from "@/lib/types";

const NOT_READY = "الدفع الإلكتروني المتاح دلوقتي هو Paymob بس";
const LOGIN = "يجب تسجيل الدخول";

/* eslint-disable @typescript-eslint/no-explicit-any */
async function owner() {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase: supabase as any, user };
}

export async function getGatewaysAction(): Promise<Result<Record<GatewayId, GatewayState>>> {
  const { supabase, user } = await owner();
  if (!user) return { ok: false, error: LOGIN };
  const { data, error } = await supabase.from("seller_gateways").select("gateway, enabled, mode, fields").eq("seller_id", user.id);
  if (error) return { ok: false, error: "تعذر تحميل بيانات الربط" };
  const out = {} as Record<GatewayId, GatewayState>;
  for (const id of GATEWAY_IDS) out[id] = { ...EMPTY_GATEWAY };
  for (const row of (data ?? []) as { gateway: string; enabled: boolean; mode: GatewayMode; fields: Record<string, string> }[]) {
    if (isGatewayId(row.gateway)) out[row.gateway] = { enabled: row.enabled, mode: row.mode, fields: row.fields ?? {}, hasSecret: true };
  }
  return { ok: true, data: out };
}

export async function saveGatewayAction(
  id: GatewayId,
  input: { mode: GatewayMode; fields: Record<string, string>; sealed?: string },
): Promise<Result<null>> {
  if (id !== "paymob") return { ok: false, error: NOT_READY };
  const { supabase, user } = await owner();
  if (!user) return { ok: false, error: LOGIN };
  const limited = await enforceRateLimit("gateway-save", user.id, 20, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const fields: Record<string, string> = {};
  for (const f of GATEWAYS[id].fields.filter((x) => !x.secret)) {
    let v = typeof input?.fields?.[f.key] === "string" ? input.fields[f.key].trim() : "";
    if (f.key === "integrationId") v = normalizeIntegrationIds(v);
    if (!f.pattern.test(v)) return { ok: false, error: `قيمة غير صالحة: ${f.label}` };
    fields[f.key] = v;
  }
  const mode: GatewayMode = input?.mode === "live" ? "live" : "test";
  const sealed = typeof input?.sealed === "string" ? input.sealed : "";
  const existing = await supabase.from("seller_gateways").select("gateway").eq("seller_id", user.id).eq("gateway", id).maybeSingle();
  if (existing.error) return { ok: false, error: "تعذر الحفظ" };
  if (!existing.data) {
    if (!sealed) return { ok: false, error: "أدخل مفاتيح البوابة الأول" };
    const ins = await supabase.from("seller_gateways").insert({ seller_id: user.id, gateway: id, mode, fields, sealed });
    if (ins.error) return { ok: false, error: "تعذر الحفظ" };
    return { ok: true, data: null };
  }
  const patch: Record<string, unknown> = { mode, fields };
  if (sealed) patch.sealed = sealed;
  const upd = await supabase.from("seller_gateways").update(patch).eq("seller_id", user.id).eq("gateway", id);
  if (upd.error) return { ok: false, error: "تعذر الحفظ" };
  // a changed key or mode turns the gateway off in the database, so the store page stops offering it too
  return syncPayOption(supabase, user.id, id);
}

// Update-then-insert, never an upsert: an upsert also writes seller_id on conflict, and the column grants forbid
// that for authenticated, so the whole statement failed silently and the gateway never reached the storefront.
async function syncPayOption(supabase: any, userId: string, id: GatewayId): Promise<Result<null>> {
  const g = await supabase.from("seller_gateways").select("enabled").eq("seller_id", userId).eq("gateway", id).maybeSingle();
  const enabled = Boolean(g.data?.enabled);
  const cur = await supabase.from("store_configs").select("config").eq("seller_id", userId).maybeSingle();
  const cfg = sanitizeConfig((cur.data?.config ?? {}) as never);
  const rest = cfg.payOptions.filter((o) => o !== id);
  const next = { ...cfg, payOptions: enabled ? [...rest, id] : rest };
  const updated = await supabase.from("store_configs").update({ config: next as unknown as Json }).eq("seller_id", userId).select("seller_id");
  if (updated.error) return { ok: false, error: "تعذر التحديث" };
  if (!updated.data || updated.data.length === 0) {
    const inserted = await supabase.from("store_configs").insert({ seller_id: userId, config: next as unknown as Json });
    if (inserted.error) {
      // two writers at once for a seller with no row: the second one lost the insert, so it updates instead
      const retry = await supabase.from("store_configs").update({ config: next as unknown as Json }).eq("seller_id", userId).select("seller_id");
      if (retry.error || !retry.data || retry.data.length === 0) return { ok: false, error: "تعذر التحديث" };
    }
  }
  return { ok: true, data: null };
}

export async function setGatewayEnabledAction(id: GatewayId, enabled: boolean): Promise<Result<null>> {
  if (id !== "paymob") return { ok: false, error: NOT_READY };
  const { supabase, user } = await owner();
  if (!user) return { ok: false, error: LOGIN };
  const limited = await enforceRateLimit("gateway-toggle", user.id, 30, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  // 0132/0134: enabled flips only through definer-checked functions. Turning a gateway ON is checked by the server:
  // the stored keys must decrypt (AES-GCM + AAD) and the enable is bound to the exact value that was checked.
  if (enabled) {
    const stored = await serviceRpc("gateway_sealed_for", { p_seller: user.id, p_gateway: id });
    const sealed = stored.data;
    if (stored.error || typeof sealed !== "string" || sealed.length === 0) return { ok: false, error: "احفظ مفاتيح البوابة الأول" };
    if (!unsealGatewaySecrets(id, sealed)) return { ok: false, error: "مفاتيح البوابة مش سليمة، احفظها تاني" };
    const sha = createHash("sha256").update(sealed, "utf8").digest("hex");
    const on = await serviceRpc("set_gateway_enabled_verified", { p_seller: user.id, p_gateway: id, p_enabled: true, p_sealed_sha256: sha });
    if (on.error) {
      const msg = String(on.error.message ?? "");
      if (msg.includes("gateway_not_found") || msg.includes("gateway_not_sealed")) return { ok: false, error: "احفظ مفاتيح البوابة الأول" };
      if (msg.includes("sealed_changed")) return { ok: false, error: "المفاتيح اتغيرت، جرّب تاني" };
      if (msg.includes("forbidden")) return { ok: false, error: "متجرك لسه قيد المراجعة. تفعيل بوابة الدفع هيتاح بعد ما فريق Orderly يفعّل حسابك." };
      return { ok: false, error: "تعذر التحديث" };
    }
  } else {
    const upd = await supabase.rpc("set_gateway_enabled", { p_gateway: id, p_enabled: false });
    if (upd.error) {
      const msg = String(upd.error?.message ?? "");
      if (msg.includes("gateway_not_found")) return { ok: false, error: "احفظ مفاتيح البوابة الأول" };
      return { ok: false, error: "تعذر التحديث" };
    }
  }
  return syncPayOption(supabase, user.id, id);
}
