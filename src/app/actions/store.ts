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
import { serviceRpc, supabaseServer } from "@/lib/supabase/server";
import type { CustomerOrder, Product, PublicStore, Result, Session, StoreSettings } from "@/lib/types";

function firstIssue(error: { issues: { message: string }[] }) {
  return error.issues[0]?.message ?? "بيانات غير صالحة";
}

const STORE_UNAVAILABLE = "المتجر غير متاح دلوقتي";

function translateStoreError(message: string) {
  if (message.includes("store_not_found")) return STORE_UNAVAILABLE;
  if (message.includes("invalid_items")) return "الأصناف المختارة غير متاحة، حدّث الصفحة وجرب تاني";
  if (message.includes("invalid_customer")) return "بيانات العميل غير صالحة";
  if (message.includes("store_busy")) return "المتجر عنده طلبات كتير تحت المراجعة، جرب بعد شوية";
  if (message.includes("too_many_pending_for_phone")) return "عندك طلبات لسه تحت المراجعة عند المتجر ده، استنى ردهم";
  if (message.includes("phone_daily_limit")) return "وصلت الحد اليومي للطلبات من الرقم ده";
  if (message.includes("maintenance_mode")) return "المنصة في وضع الصيانة دلوقتي، جرب بعدين";
  if (message.includes("free_plan_limit_reached")) return "المتجر وصل لحد طلبات هذا الشهر";
  if (message.includes("row-level security") || message.includes("permission denied")) return "مش مسموح بالعملية دي";
  if (message.includes("store_slug_taken")) return "الرابط ده مستخدم، اختار غيره";
  if (message.includes("invalid_store_slug")) return "الرابط غير صالح أو محجوز، اختار غيره";
  if (message.includes("products_limit_reached")) return "وصلت الحد الأقصى للمنتجات (100)";
  if (message.includes("free_plan_limit_reached")) return "وصلت لحد الخطة المجانية للطلبات هذا الشهر";
  if (message.includes("seller_suspended")) return "الحساب موقوف، تواصل مع الدعم";
  if (message.includes("order_pending_review")) return "راجع الطلب الأول بالقبول أو الرفض";
  if (message.includes("order_not_found")) return "الطلب غير موجود";
  return "تعذر تنفيذ العملية، جرب تاني";
}

function translateAuth(message: string) {
  const text = message.toLowerCase();
  if (text.includes("user already registered")) return "البريد الإلكتروني مستخدم بالفعل";
  if (text.includes("rate limit") || text.includes("too many")) return "محاولات كثيرة، جرب بعد شوية";
  if (text.includes("password")) return "كلمة السر ضعيفة، استخدم 8 حروف ورقم على الأقل";
  return "تعذر إنشاء الحساب، جرب تاني";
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
  return {
    ok: true,
    data: {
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
  });
  if (error || typeof data !== "string") return { ok: false, error: translateStoreError(error?.message ?? "") };
  return { ok: true, data: { publicId: data } };
}

/* ------------------------------ customers ------------------------------- */

export async function signUpCustomerAction(input: unknown): Promise<Result<Session>> {
  const parsed = customerRegisterSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const byClient = await enforceClientLimit("csignup", 5, 60 * 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const byEmail = await enforceRateLimit("csignup-acct", parsed.data.email.toLowerCase(), 3, 60 * 60 * 1000);
  if (!byEmail.ok) return tooMany(byEmail);

  const supabase = await supabaseServer();
  const { email, password, name, phone } = parsed.data;
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    // Read by the handle_new_user trigger, which creates the customers row.
    options: { data: { account_type: "customer", name, phone } },
  });
  if (error) return { ok: false, error: translateAuth(error.message) };
  if (!data.user) return { ok: false, error: "تعذر إنشاء الحساب" };
  return {
    ok: true,
    data: {
      userId: data.user.id,
      email,
      storeName: "",
      isAdmin: false,
      isCustomer: true,
      pendingConfirmation: !data.session,
    },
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
  const { data, error } = await supabase.from("products").select("*").order("created_at", { ascending: true });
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
    ? supabase.from("products").update({ name, price, active }).eq("id", id).select().single()
    : supabase.from("products").insert({ seller_id: user.id, name, price, active }).select().single();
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
  const { error } = await supabase.from("products").delete().eq("id", id);
  if (error) return { ok: false, error: translateStoreError(error.message) };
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
