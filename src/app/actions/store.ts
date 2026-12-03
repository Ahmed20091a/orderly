"use server";

import { revalidatePath } from "next/cache";
import {
  customerRegisterSchema,
  productSchema,
  storeOrderSchema,
  storeSettingsSchema,
  storeSlugSchema,
  uuidSchema,
} from "@/lib/validation";
import { enforceClientLimit, enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { beginEmailSignup } from "@/lib/signup-code";
import { background } from "@/lib/background";
import { notifyOwnerSignup } from "@/lib/owner-notify";
import { deleteAuthUser, serviceRpc, supabaseServer } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/types";
import { computeQuote, couponExpiryInstant, sanitizeConfig, toPublicConfig, validatePayRules, type StoreConfig, type Quote } from "@/lib/pricing";
import type { AbandonedCheckout, CustomerOrder, Product, PublicStore, Result, Session, StoreSettings } from "@/lib/types";
import { canonicalEmail } from "@/lib/email-canon";

function firstIssue(error: { issues: { message: string }[] }) {
  return error.issues[0]?.message ?? "بيانات غير صالحة";
}

const STORE_UNAVAILABLE = "المتجر غير متاح دلوقتي";

function translateStoreError(message: string) {
  if (message.includes("store_not_found")) return STORE_UNAVAILABLE;
  if (message.includes("invalid_pricing")) return "السعر اتغير، حدّث الصفحة وجرب تاني";
  if (message.includes("invalid_items")) return "الأصناف المختارة غير متاحة، حدّث الصفحة وجرب تاني";
  if (message.includes("invalid_customer")) return "بيانات العميل غير صالحة";
  if (message.includes("store_busy")) return "المتجر عنده طلبات كتير تحت المراجعة، جرب بعد شوية";
  if (message.includes("too_many_pending_for_phone")) return "عندك طلبات لسه تحت المراجعة عند المتجر ده، استنى ردهم";
  if (message.includes("coupon_exhausted")) return "كود الخصم خلص عدد مرات استخدامه";
  if (message.includes("coupon_already_used")) return "استخدمت كود الخصم ده قبل كده";
  if (message.includes("coupon_expired")) return "كود الخصم انتهت صلاحيته";
  if (message.includes("invalid_request")) return "تعذر تنفيذ الطلب، حدّث الصفحة وجرب تاني";
  if (message.includes("phone_daily_limit")) return "وصلت الحد اليومي للطلبات من الرقم ده";
  if (message.includes("maintenance_mode")) return "المنصة في وضع الصيانة دلوقتي، جرب بعدين";
  if (message.includes("free_plan_limit_reached")) return "المتجر وصل لحد طلبات هذا الشهر";
  if (message.includes("row-level security") || message.includes("permission denied")) return "مش مسموح بالعملية دي";
  if (message.includes("store_slug_taken")) return "الرابط ده مستخدم، اختار غيره";
  if (message.includes("invalid_store_slug")) return "الرابط غير صالح أو محجوز، اختار غيره";
  if (message.includes("products_limit_reached")) return "وصلت الحد الأقصى للمنتجات (100)";
  if (message.includes("free_plan_limit_reached")) return "وصلت لحد الخطة المجانية للطلبات هذا الشهر";
  if (message.includes("seller_pending")) return "متجرك لسه قيد المراجعة. هتقدر تستقبل الطلبات بعد ما فريق Orderly يفعّل حسابك.";
  if (message.includes("seller_suspended")) return "الحساب موقوف، تواصل مع الدعم";
  if (message.includes("order_pending_review")) return "راجع الطلب الأول بالقبول أو الرفض";
  if (message.includes("idempotency_key_reused")) return "الطلب اتغير بعد ما اتبعت، افتح الصفحة تاني وابعته من جديد";
  if (message.includes("order_not_found")) return "الطلب غير موجود";
  return "تعذر تنفيذ العملية، جرب تاني";
}

const normalizeCodeForStorage = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "");

type QuoteLine = { productId: string; quantity: number };

/** Reads the store's own prices and settings and prices the cart. Null when the store is not open. */
async function loadQuote(slug: string, lines: QuoteLine[], governorate: string, couponCode: string) {
  const { data, error } = await serviceRpc("get_quote_data", { p_slug: slug });
  if (error || !data || typeof data !== "object") return null;
  const raw = data as { config?: Partial<StoreConfig>; products?: { id: string; price: number }[] };
  const prices = new Map((raw.products ?? []).map((p) => [String(p.id), Number(p.price)]));
  const priced: { price: number; quantity: number }[] = [];
  for (const line of lines) {
    const price = prices.get(line.productId);
    if (price === undefined) return null;
    priced.push({ price, quantity: line.quantity });
  }
  const config = sanitizeConfig(raw.config);
  return { config, quote: computeQuote({ lines: priced, governorate: governorate || null, couponCode, config }) };
}

/* ----------------------------- public store ----------------------------- */

/** Public store page. Unknown, closed and suspended stores all answer the same way. */
export async function getPublicStoreAction(slug: string): Promise<Result<PublicStore>> {
  const parsed = storeSlugSchema.safeParse(slug);
  if (!parsed.success) return { ok: false, error: STORE_UNAVAILABLE };

  const byClient = await enforceClientLimit("store-read", 60, 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const bySlug = await enforceRateLimit("store-read-slug", parsed.data, 300, 60 * 1000);
  if (!bySlug.ok) return tooMany(bySlug);

  const { data, error } = await serviceRpc("get_public_store", { p_slug: parsed.data });
  if (error || !data || typeof data !== "object") return { ok: false, error: STORE_UNAVAILABLE };
  const raw = data as Record<string, unknown>;
  const products = Array.isArray(raw.products) ? raw.products : [];
  const quoteData = await serviceRpc("get_quote_data", { p_slug: parsed.data });
  const rawConfig = (quoteData.data as { config?: Partial<StoreConfig> } | null)?.config;
  return {
    ok: true,
    data: {
      config: toPublicConfig(sanitizeConfig(rawConfig)),
      slug: String(raw.slug ?? parsed.data),
      storeName: String(raw.storeName ?? ""),
      currency: String(raw.currency ?? "EGP"),
      products: products.map((p) => {
        const item = (p ?? {}) as Record<string, unknown>;
        return { id: String(item.id), name: String(item.name), price: Number(item.price) };
      }),
    },
  };
}

/**
 * Store order. Prices and names are never accepted from the client: the database
 * reads them from the seller's products. Protections, in order: honeypot, schema,
 * per-client limit, per-phone limit, per-store limit, then the database caps
 * (pending per store, pending per phone, orders per phone per day).
 */
export async function submitStoreOrderAction(slug: string, input: unknown): Promise<Result<{ publicId: string }>> {
  const slugCheck = storeSlugSchema.safeParse(slug);
  if (!slugCheck.success) return { ok: false, error: STORE_UNAVAILABLE };
  const parsed = storeOrderSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  // honeypot: a bot that fills the hidden field gets a success-looking answer and nothing is stored
  if (parsed.data.website && parsed.data.website.trim() !== "") return { ok: true, data: { publicId: "" } };

  const byClient = await enforceClientLimit("store-order", 5, 10 * 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const digits = parsed.data.customerPhone.replace(/[^0-9]/g, "").slice(-10);
  const byPhone = await enforceRateLimit("store-order-phone", digits, 5, 60 * 60 * 1000);
  if (!byPhone.ok) return tooMany(byPhone);
  const byStore = await enforceRateLimit("store-order-slug", slugCheck.data, 60, 60 * 60 * 1000);
  if (!byStore.ok) return tooMany(byStore);

  // an optional customer session links the order to the account
  let userId: string | null = null;
  try {
    const supabase = await supabaseServer();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: customer } = await supabase.from("customers").select("id").eq("id", user.id).maybeSingle();
      if (customer) userId = user.id;
    }
  } catch {
    userId = null;
  }

  // delivery and discount are computed here from the seller's own prices and settings, never taken from the browser
  const quoted = await loadQuote(slugCheck.data, parsed.data.lines, parsed.data.governorate ?? "", parsed.data.couponCode ?? "");
  if (!quoted) return { ok: false, error: STORE_UNAVAILABLE };
  if (!parsed.data.governorate) return { ok: false, error: "اختار المحافظة" };
  const wanted = parsed.data.paymentMethod ?? "cash";
  if (wanted !== "cash" && wanted !== "instapay" && wanted !== "vodafone_cash" && wanted !== "paymob") return { ok: false, error: "طريقة الدفع غير متاحة دلوقتي" };
  if (!quoted.config.payOptions.includes(wanted)) return { ok: false, error: "طريقة الدفع غير متاحة في المتجر ده" };
  if (parsed.data.couponCode && quoted.quote.couponState !== "applied") return { ok: false, error: "كود الخصم غير صالح" };

  const usedCoupon = quoted.quote.couponState === "applied" ? quoted.config.coupons.find((x) => x.code === normalizeCodeForStorage(parsed.data.couponCode ?? "")) : undefined;
  const couponLimits = usedCoupon
    ? { coupon_max_uses: usedCoupon.maxUses, coupon_per_phone: usedCoupon.perPhone, ...(couponExpiryInstant(usedCoupon.expiresAt) ? { coupon_expires: couponExpiryInstant(usedCoupon.expiresAt) } : {}) }
    : {};
  const { data, error } = await serviceRpc("submit_store_order", {
    p_slug: slugCheck.data,
    p_customer: {
      name: parsed.data.customerName,
      phone: parsed.data.customerPhone,
      address: parsed.data.customerAddress,
      notes: parsed.data.notes,
    },
    p_lines: parsed.data.lines.map((line) => ({ product_id: line.productId, quantity: line.quantity })),
    p_user: userId,
    p_idem: parsed.data.idempotencyKey ?? null,
    p_pricing: {
      ...couponLimits,
      governorate: parsed.data.governorate,
      shipping: quoted.quote.shipping,
      discount: quoted.quote.discount,
      coupon: quoted.quote.couponState === "applied" ? normalizeCodeForStorage(parsed.data.couponCode ?? "") : null,
      // an online payment starts as an unpaid order; the gateway step marks the method
      payment: wanted === "paymob" ? "cash" : wanted,
    },
  });
  if (error || typeof data !== "string") return { ok: false, error: translateStoreError(error?.message ?? "") };
  return { ok: true, data: { publicId: data } };
}

/* ------------------------------ customers ------------------------------- */

export async function signUpCustomerAction(input: unknown): Promise<Result<Session>> {
  const parsed = customerRegisterSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const burst = await enforceClientLimit("csignup-burst", 3, 10 * 1000);
  if (!burst.ok) return tooMany(burst);
  const byClient = await enforceClientLimit("csignup", 20, 60 * 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const byEmail = await enforceRateLimit("csignup-acct", canonicalEmail(parsed.data.email), 10, 60 * 60 * 1000);
  if (!byEmail.ok) return tooMany(byEmail);

  const { email, password, name, phone } = parsed.data;
  // The profile fields are read by the handle_new_user trigger, which creates the customers row.
  const started = await beginEmailSignup(email, password, { account_type: "customer", name, phone });
  if (!started.ok) return { ok: false, error: started.error };
  background(() => notifyOwnerSignup(null));
  return {
    ok: true,
    data: { userId: started.userId, email, storeName: "", isAdmin: false, isCustomer: true, pendingConfirmation: true, codeSent: true },
  };
}

export async function customerOrdersAction(): Promise<Result<CustomerOrder[]>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { data, error } = await supabase.rpc("customer_orders");
  if (error || !Array.isArray(data)) return { ok: false, error: "تعذر تحميل الطلبات" };
  const rows = data as Record<string, unknown>[];
  return {
    ok: true,
    data: rows.map((row) => ({
      publicId: String(row.publicId),
      storeName: String(row.storeName),
      status: row.status as CustomerOrder["status"],
      reviewStatus: row.reviewStatus as CustomerOrder["reviewStatus"],
      deliveryStatus: row.deliveryStatus as CustomerOrder["deliveryStatus"],
      paymentStatus: row.paymentStatus as CustomerOrder["paymentStatus"],
      items: Array.isArray(row.items)
        ? (row.items as { name: string; quantity: number }[]).map((i) => ({ name: String(i.name), quantity: Number(i.quantity) }))
        : [],
      total: Number(row.total),
      currency: String(row.currency ?? "EGP"),
      createdAt: String(row.createdAt),
    })),
  };
}

/* ------------------------------- seller --------------------------------- */

export async function getStoreSettingsAction(): Promise<Result<StoreSettings>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { data, error } = await supabase.from("sellers").select("store_slug, store_open").eq("id", user.id).maybeSingle();
  if (error || !data) return { ok: false, error: "تعذر تحميل إعدادات المتجر" };
  return { ok: true, data: { slug: data.store_slug, open: data.store_open } };
}

export async function setStoreAction(input: unknown): Promise<Result<StoreSettings>> {
  const parsed = storeSettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const limited = await enforceRateLimit("store-set", user.id, 20, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const { error } = await supabase.rpc("set_store", { p_slug: parsed.data.slug, p_open: parsed.data.open });
  if (error) return { ok: false, error: translateStoreError(error.message) };
  revalidatePath("/dashboard/store");
  return { ok: true, data: { slug: parsed.data.slug, open: parsed.data.open } };
}

export async function listProductsAction(): Promise<Result<Product[]>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { data, error } = await supabase.from("products").select("id,name,price,active").order("created_at", { ascending: true });
  if (error || !data) return { ok: false, error: "تعذر تحميل المنتجات" };
  return { ok: true, data: data.map((p) => ({ id: p.id, name: p.name, price: Number(p.price), active: p.active })) };
}

export async function saveProductAction(input: unknown): Promise<Result<Product>> {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const limited = await enforceRateLimit("product-save", user.id, 60, 60 * 1000);
  if (!limited.ok) return tooMany(limited);

  const { id, name, price, active } = parsed.data;
  const query = id
    ? supabase.from("products").update({ name, price, active }).eq("id", id).eq("seller_id", user.id).select("id,name,price,active").single()
    : supabase.from("products").insert({ seller_id: user.id, name, price, active }).select("id,name,price,active").single();
  const { data, error } = await query;
  if (error || !data) return { ok: false, error: translateStoreError(error?.message ?? "") };
  revalidatePath("/dashboard/products");
  return { ok: true, data: { id: data.id, name: data.name, price: Number(data.price), active: data.active } };
}

export async function deleteProductAction(id: string): Promise<Result<null>> {
  const idCheck = uuidSchema.safeParse(id);
  if (!idCheck.success) return { ok: false, error: "معرّف غير صالح" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { data: removed, error } = await supabase
    .from("products")
    .delete()
    .eq("id", id)
    .eq("seller_id", user.id)
    .select("id");
  if (error) return { ok: false, error: translateStoreError(error.message) };
  if (!removed || removed.length === 0) return { ok: false, error: "تعذر حذف المنتج" };
  revalidatePath("/dashboard/products");
  return { ok: true, data: null };
}

export async function reviewOrderAction(id: string, decision: string): Promise<Result<null>> {
  const idCheck = uuidSchema.safeParse(id);
  if (!idCheck.success) return { ok: false, error: "معرّف الطلب غير صالح" };
  if (decision !== "accept" && decision !== "reject") return { ok: false, error: "قرار غير صالح" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const limited = await enforceRateLimit("order-review", user.id, 60, 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const { error } = await supabase.rpc("review_order", { p_order_id: idCheck.data, p_decision: decision });
  if (error) return { ok: false, error: translateStoreError(error.message) };
  revalidatePath("/dashboard/orders");
  return { ok: true, data: null };
}

/* ----------------------- pricing settings and quotes ---------------------- */

export async function quoteStoreOrderAction(
  slug: string,
  lines: QuoteLine[],
  governorate: string,
  couponCode: string,
): Promise<Result<Quote>> {
  const slugCheck = storeSlugSchema.safeParse(slug);
  if (!slugCheck.success) return { ok: false, error: STORE_UNAVAILABLE };
  const parsedLines = storeOrderSchema.shape.lines.safeParse(lines);
  if (!parsedLines.success) return { ok: false, error: firstIssue(parsedLines.error) };
  if (typeof governorate !== "string" || governorate.length > 40 || typeof couponCode !== "string" || couponCode.length > 24) {
    return { ok: false, error: "بيانات غير صالحة" };
  }
  const byClient = await enforceClientLimit("store-quote", 120, 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const bySlug = await enforceRateLimit("store-quote-slug", slugCheck.data, 600, 60 * 1000);
  if (!bySlug.ok) return tooMany(bySlug);
  const quoted = await loadQuote(slugCheck.data, parsedLines.data, governorate, couponCode);
  if (!quoted) return { ok: false, error: STORE_UNAVAILABLE };
  return { ok: true, data: quoted.quote };
}

export async function getStoreConfigAction(): Promise<Result<StoreConfig>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { data, error } = await supabase.from("store_configs").select("config").eq("seller_id", user.id).maybeSingle();
  if (error) return { ok: false, error: "تعذر تحميل الإعدادات" };
  return { ok: true, data: sanitizeConfig(data?.config as Partial<StoreConfig> | undefined) };
}

export async function saveStoreConfigAction(input: StoreConfig): Promise<Result<StoreConfig>> {
  if (!input || typeof input !== "object") return { ok: false, error: "بيانات غير صالحة" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const limited = await enforceRateLimit("store-config", user.id, 60, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  // only the three payment options that exist in this phase are stored
  const clean = sanitizeConfig(input);
  // online gateways are switched on from the gateways page, which owns that part of the list
  const gw = await supabase.from("seller_gateways" as never).select("gateway").eq("seller_id", user.id).eq("enabled", true);
  const live = new Set(((gw.data ?? []) as unknown as { gateway: string }[]).map((r) => r.gateway));
  clean.payOptions = clean.payOptions.filter((o) => o === "cash" || o === "instapay" || o === "vodafone_cash" || live.has(o));
  // at least one method must stay on, and a transfer method needs its own valid details; the client cannot bypass this
  const bad = validatePayRules(clean);
  if (bad) return { ok: false, error: bad };
  // update first, insert only when the seller has no row yet. An upsert would also try to write seller_id, which the column grants forbid.
  const updated = await supabase.from("store_configs").update({ config: clean as unknown as Json }).eq("seller_id", user.id).select("seller_id");
  if (updated.error) return { ok: false, error: translateStoreError(updated.error.message) };
  if (!updated.data || updated.data.length === 0) {
    const inserted = await supabase.from("store_configs").insert({ seller_id: user.id, config: clean as unknown as Json });
    if (inserted.error) {
      // two saves at once for a seller with no row: the second one lost the insert, so it updates instead
      const retry = await supabase.from("store_configs").update({ config: clean as unknown as Json }).eq("seller_id", user.id).select("seller_id");
      if (retry.error || !retry.data || retry.data.length === 0) return { ok: false, error: translateStoreError(inserted.error.message) };
    }
  }
  return { ok: true, data: clean };
}

export async function captureLeadAction(
  slug: string,
  input: { name: string; phone: string; lines: QuoteLine[] },
): Promise<void> {
  const slugCheck = storeSlugSchema.safeParse(slug);
  const parsed = storeOrderSchema.pick({ customerName: true, customerPhone: true, lines: true }).safeParse({
    customerName: input?.name,
    customerPhone: input?.phone,
    lines: input?.lines,
  });
  if (!slugCheck.success || !parsed.success) return;
  const byClient = await enforceClientLimit("store-lead", 10, 60 * 60 * 1000);
  if (!byClient.ok) return;
  const digits = parsed.data.customerPhone.replace(/[^0-9]/g, "").slice(-10);
  const byPhone = await enforceRateLimit("store-lead-phone", digits, 6, 60 * 60 * 1000);
  if (!byPhone.ok) return;
  await serviceRpc("capture_lead", {
    p_slug: slugCheck.data,
    p_name: parsed.data.customerName,
    p_phone: parsed.data.customerPhone,
    p_lines: parsed.data.lines.map((l) => ({ product_id: l.productId, quantity: l.quantity })),
  });
}

export async function listLeadsAction(): Promise<Result<AbandonedCheckout[]>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { data, error } = await supabase.from("leads").select("id,name,phone,items_count,total,created_at").order("created_at", { ascending: false }).limit(200);
  if (error || !data) return { ok: false, error: "تعذر تحميل الطلبات غير المكتملة" };
  return {
    ok: true,
    data: data.map((l) => ({ id: l.id, name: l.name, phone: l.phone, itemsCount: l.items_count, total: Number(l.total), createdAt: l.created_at })),
  };
}

export async function dismissLeadAction(id: string): Promise<Result<null>> {
  const idCheck = uuidSchema.safeParse(id);
  if (!idCheck.success) return { ok: false, error: "معرّف غير صالح" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { error } = await supabase.from("leads").delete().eq("id", idCheck.data);
  if (error) return { ok: false, error: translateStoreError(error.message) };
  return { ok: true, data: null };
}

export type OpenStore = { slug: string; storeName: string };

export type OpenProduct = { name: string; price: number; currency: string; storeSlug: string; storeName: string };

/** Products of open stores, for browsing. Only name, price, currency and the store's name and link leave the database. */
export async function listOpenProductsAction(query?: string): Promise<Result<OpenProduct[]>> {
  const byClient = await enforceClientLimit("products-list", 40, 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const q = typeof query === "string" ? query.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60) : "";
  const { data, error } = await serviceRpc("list_open_products", { p_q: q || null, p_limit: 48 });
  if (error || !Array.isArray(data)) return { ok: false, error: "تعذر تحميل المنتجات" };
  const items = (data as Record<string, unknown>[])
    .filter((r) => typeof r.name === "string" && typeof r.storeSlug === "string" && typeof r.storeName === "string" && Number.isFinite(Number(r.price)))
    .map((r) => ({ name: r.name as string, price: Number(r.price), currency: typeof r.currency === "string" ? r.currency : "EGP", storeSlug: r.storeSlug as string, storeName: r.storeName as string }));
  return { ok: true, data: items };
}

/** Stores that chose to be public. Only the name and the link slug leave the database. */
export async function listOpenStoresAction(): Promise<Result<OpenStore[]>> {
  const byClient = await enforceClientLimit("stores-list", 30, 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const { data, error } = await serviceRpc("list_open_stores", { p_limit: 60 });
  if (error || !Array.isArray(data)) return { ok: false, error: "تعذر تحميل المتاجر" };
  const stores = (data as Record<string, unknown>[])
    .filter((s) => typeof s.slug === "string" && typeof s.storeName === "string")
    .map((s) => ({ slug: s.slug as string, storeName: s.storeName as string }));
  return { ok: true, data: stores };
}

/**
 * Customer deletes their own account. Orders stay in the merchants' books, but the customer's
 * name, phone, address and notes are blanked and the link to the account is cut, then the login is removed.
 */
export async function deleteCustomerAccountAction(confirmEmail: string): Promise<Result<null>> {
  if (typeof confirmEmail !== "string" || confirmEmail.length > 200) return { ok: false, error: "اكتب بريدك الإلكتروني للتأكيد" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !user.email) return { ok: false, error: "يجب تسجيل الدخول" };
  const { data: customer } = await supabase.from("customers").select("id").eq("id", user.id).maybeSingle();
  if (!customer) return { ok: false, error: "الحذف من هنا لحسابات العملاء فقط" };
  if (canonicalEmail(confirmEmail) !== canonicalEmail(user.email)) return { ok: false, error: "البريد المكتوب مش مطابق لبريد الحساب" };
  const limited = await enforceRateLimit("cdelete", user.id, 3, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const cleaned = await serviceRpc("anonymize_customer", { p_user: user.id });
  if (cleaned.error) return { ok: false, error: "تعذر حذف الحساب، جرب تاني" };
  const removed = await deleteAuthUser(user.id);
  if (!removed) return { ok: false, error: "تم مسح بياناتك من الطلبات لكن تعذر إغلاق الدخول، تواصل مع الدعم" };
  await supabase.auth.signOut();
  revalidatePath("/");
  return { ok: true, data: null };
}
