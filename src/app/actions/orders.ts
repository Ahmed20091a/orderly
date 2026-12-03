"use server";

import { revalidatePath } from "next/cache";
import { orderInputSchema, orderUpdateSchema, publicIdSchema, uuidSchema } from "@/lib/validation";
import { enforceClientLimit, enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { serviceRpc, supabaseServer } from "@/lib/supabase/server";
import { toPublicOrder } from "@/lib/public-order";
import { mapOrder } from "@/lib/api/map";
import type { Order, OrderStatus, PublicOrder, Result } from "@/lib/types";
import type { Database } from "@/lib/supabase/types";

type OrderRow = Database["public"]["Tables"]["orders"]["Row"];
type ItemRow = Database["public"]["Tables"]["order_items"]["Row"];
// Explicit column lists: every query names the fields mapOrder/mapItem actually read (db item 8).
const ORDER_COLS =
  "id,public_id,customer_name,customer_phone,customer_address,channel,notes,status,payment_status,payment_method,delivery_status,review_status,source,governorate,shipping_fee,discount,coupon_code,total,created_at,updated_at";
const ITEM_COLS = "id,order_id,name,quantity,price,position";
const ORDER_STATUSES = ["new", "confirmed", "shipped", "delivered", "cancelled", "returned"];

function firstIssue(error: { issues: { message: string }[] }) {
  return error.issues[0]?.message ?? "بيانات غير صالحة";
}

function translateDbError(message: string) {
  if (message.includes("free_plan_limit_reached"))
    return "وصلت لحد الخطة المجانية للطلبات هذا الشهر";
  if (message.includes("seller_pending")) return "متجرك لسه قيد المراجعة. هتقدر تستقبل الطلبات بعد ما فريق Orderly يفعّل حسابك.";
  if (message.includes("seller_suspended")) return "الحساب موقوف، تواصل مع الدعم";
  if (message.includes("maintenance_mode")) return "المنصة في وضع الصيانة دلوقتي، إنشاء الطلبات الجديدة متوقف مؤقتًا";
  if (message.includes("order_total_too_large")) return "إجمالي الطلب كبير جدًا";
  if (message.includes("invalid_items")) return "بيانات الأصناف غير صالحة";
  if (message.includes("order_counted_this_month"))
    return "الطلب ده محسوب في طلبات الشهر، الغيه بدل ما تحذفه";
  if (message.includes("order_final"))
    return "الطلبات المدفوعة أو المستردة مش بتتحذف، دي سجلات مالية. لو محتاج تشيله من قدامك، الغيه بدل ما تحذفه";
  if (message.includes("invalid_payment_transition"))
    return "الطلب المدفوع مش بيرجع لغير مدفوع. لو الفلوس اترجعت للعميل اختار مستردة";
  if (message.includes("order_pending_review"))
    return "راجع الطلب الأول (قبول أو رفض) قبل تعديل أصنافه";
  if (message.includes("order_not_found")) return "الطلب غير موجود";
  if (message.includes("row-level security") || message.includes("permission denied"))
    return "مش مسموح بالعملية دي";
  return "تعذر تنفيذ العملية، جرب تاني";
}

export async function createOrderAction(input: unknown): Promise<Result<Order>> {
  const parsed = orderInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };

  const limited = await enforceRateLimit("order-create", user.id, 30, 60 * 1000);
  if (!limited.ok) return tooMany(limited);

  const data = parsed.data;

  // One RPC = one transaction: the order row and all its items are created
  // together or not at all. Nothing is left behind when an item is rejected, and
  // there is no compensating delete. seller_id comes from auth.uid() inside the
  // function, never from the client.
  const { data: newId, error } = await supabase.rpc("create_order", {
    p_order: {
      customer_name: data.customerName,
      customer_phone: data.customerPhone,
      customer_address: data.customerAddress || "",
      channel: data.channel,
      notes: data.notes || "",
      payment_method: data.paymentMethod,
      payment_status: data.paymentStatus,
      delivery_status: data.deliveryStatus,
    },
    p_items: data.items.map((item) => ({ name: item.name, quantity: item.quantity, price: item.price })),
  });
  if (error || typeof newId !== "string") return { ok: false, error: translateDbError(error?.message ?? "") };

  const [{ data: order }, { data: items }] = await Promise.all([
    supabase.from("orders").select(ORDER_COLS).eq("id", newId).single(),
    supabase.from("order_items").select(ITEM_COLS).eq("order_id", newId).order("position", { ascending: true }),
  ]);
  if (!order) return { ok: false, error: "تعذر تحميل الطلب بعد إنشائه" };

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/orders");
  return { ok: true, data: mapOrder(order as OrderRow, (items ?? []) as ItemRow[]) };
}

export async function updateOrderAction(
  id: string,
  patch: {
    status?: string;
    paymentStatus?: string;
    deliveryStatus?: string;
    notes?: string;
  },
): Promise<Result<Order>> {
  const idCheck = uuidSchema.safeParse(id);
  if (!idCheck.success) return { ok: false, error: "معرّف الطلب غير صالح" };

  const parsed = orderUpdateSchema.safeParse(patch);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };

  const { data: order, error } = await supabase
    .from("orders")
    .update({
      status: parsed.data.status,
      payment_status: parsed.data.paymentStatus,
      delivery_status: parsed.data.deliveryStatus,
      notes: parsed.data.notes,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select(ORDER_COLS)
    .single();

  if (error || !order) return { ok: false, error: translateDbError(error?.message ?? "") };

  const { data: items } = await supabase.from("order_items").select(ITEM_COLS).eq("order_id", id);

  revalidatePath("/dashboard");
  revalidatePath(`/dashboard/orders/${id}`);
  return { ok: true, data: mapOrder(order as OrderRow, (items ?? []) as ItemRow[]) };
}

export async function deleteOrderAction(id: string): Promise<Result<null>> {
  const idCheck = uuidSchema.safeParse(id);
  if (!idCheck.success) return { ok: false, error: "معرّف الطلب غير صالح" };

  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };

  const { error } = await supabase.from("orders").delete().eq("id", id);
  if (error) return { ok: false, error: translateDbError(error.message) };

  revalidatePath("/dashboard/orders");
  return { ok: true, data: null };
}

/**
 * Public tracking page. Visitors have no account, so this calls get_public_order
 * through the narrow service RPC. The database function returns an explicit
 * allowlist of fields (see src/lib/public-order-fields.json) and toPublicOrder()
 * drops anything else. Two rate limits apply: per client address and per token,
 * so changing a header does not give a scraper extra attempts.
 */
export async function getPublicOrderAction(publicId: string): Promise<Result<PublicOrder>> {
  const idCheck = publicIdSchema.safeParse(publicId);
  if (!idCheck.success) return { ok: false, error: "رابط غير صالح" };

  const byClient = await enforceClientLimit("public-order", 30, 60 * 1000);
  if (!byClient.ok) return tooMany(byClient);
  const byToken = await enforceRateLimit("public-order-token", publicId, 60, 60 * 1000);
  if (!byToken.ok) return tooMany(byToken);

  const { data, error } = await serviceRpc("get_public_order", { p_public_id: publicId });
  if (error) return { ok: false, error: "تعذر تحميل الطلب، جرب تاني" };

  const order = toPublicOrder(data);
  if (!order) return { ok: false, error: "الطلب غير موجود" };
  return { ok: true, data: order };
}

/**
 * Edit the customer data and the items of an existing order.
 * Ownership is checked twice: explicitly here, and again by RLS.
 */
export async function updateOrderDetailsAction(id: string, input: unknown): Promise<Result<Order>> {
  const idCheck = uuidSchema.safeParse(id);
  if (!idCheck.success) return { ok: false, error: "معرّف الطلب غير صالح" };

  const parsed = orderInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };

  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };

  const data = parsed.data;

  // One RPC = one transaction: customer fields and items change together or not at
  // all. It runs as the signed-in user, so RLS decides ownership; a foreign or
  // unknown id fails with order_not_found.
  const { error } = await supabase.rpc("update_order_details", {
    p_order_id: id,
    p_order: {
      customer_name: data.customerName,
      customer_phone: data.customerPhone,
      customer_address: data.customerAddress || "",
      channel: data.channel,
      notes: data.notes || "",
      payment_method: data.paymentMethod,
      payment_status: data.paymentStatus,
      delivery_status: data.deliveryStatus,
    },
    p_items: data.items.map((item) => ({ name: item.name, quantity: item.quantity, price: item.price })),
  });
  if (error) return { ok: false, error: translateDbError(error.message) };

  const [{ data: updated }, { data: items }] = await Promise.all([
    supabase.from("orders").select(ORDER_COLS).eq("id", id).single(),
    supabase.from("order_items").select(ITEM_COLS).eq("order_id", id).order("position", { ascending: true }),
  ]);
  if (!updated) return { ok: false, error: "الطلب غير موجود" };

  revalidatePath("/dashboard/orders");
  revalidatePath(`/dashboard/orders/${id}`);
  return { ok: true, data: mapOrder(updated as OrderRow, (items ?? []) as ItemRow[]) };
}

/** Orders of the signed-in seller. Runs on the server as the user (RLS applies), so the browser never needs the session token. */
export async function listOrdersAction(filter?: { status?: string; search?: string; limit?: number }): Promise<Result<Order[]>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };

  let query = supabase.from("orders").select(ORDER_COLS).order("created_at", { ascending: false });
  if (filter?.status && filter.status !== "all") {
    if (!ORDER_STATUSES.includes(filter.status)) return { ok: false, error: "تعذر تحميل الطلبات" };
    query = query.eq("status", filter.status as OrderStatus);
  }
  if (filter?.search) {
    // strip PostgREST filter syntax so a search term cannot reshape the query
    const term = String(filter.search).slice(0, 80).trim().replace(/[%,()*]/g, " ");
    query = query.or(`customer_name.ilike.%${term}%,customer_phone.ilike.%${term}%,public_id.ilike.%${term}%`);
  }
  if (filter?.limit) query = query.limit(Math.min(Math.max(1, Math.floor(Number(filter.limit)) || 1), 1000));

  const { data: orders, error } = await query;
  if (error || !orders) return { ok: false, error: "تعذر تحميل الطلبات" };
  const rows = orders as OrderRow[];
  if (rows.length === 0) return { ok: true, data: [] };

  const { data: items, error: itemsError } = await supabase.from("order_items").select(ITEM_COLS).in("order_id", rows.map((row) => row.id));
  if (itemsError || !items) return { ok: false, error: "تعذر تحميل الطلبات" };

  // Refund record state per refunded order (0108): drives the completed-only revenue rule.
  // A missing record on a refunded order means a legacy refund and stays treated as completed.
  const refundedIds = rows.filter((row) => row.payment_status === "refunded").map((row) => row.id);
  const refundStateByOrder = new Map<string, Order["refundState"]>();
  if (refundedIds.length > 0) {
    const { data: refunds } = await supabase.from("order_refunds").select("order_id, state").in("order_id", refundedIds);
    for (const r of refunds ?? []) refundStateByOrder.set(r.order_id as string, r.state as Order["refundState"]);
  }
  return {
    ok: true,
    data: rows.map((row) => mapOrder(row as OrderRow, items.filter((item) => item.order_id === row.id) as ItemRow[], refundStateByOrder.get(row.id) ?? null)),
  };
}

export async function getOrderAction(id: string): Promise<Result<Order>> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "الطلب غير موجود" };
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };
  const { data, error } = await supabase.from("orders").select(ORDER_COLS).eq("id", parsed.data).maybeSingle();
  if (error) return { ok: false, error: "تعذر تحميل الطلب" };
  if (!data) return { ok: false, error: "الطلب غير موجود" };
  const { data: items, error: itemsError } = await supabase.from("order_items").select(ITEM_COLS).eq("order_id", parsed.data);
  if (itemsError || !items) return { ok: false, error: "تعذر تحميل الطلب" };
  return { ok: true, data: mapOrder(data as OrderRow, items as ItemRow[]) };
}
