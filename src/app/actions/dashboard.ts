"use server";

import { supabaseServer } from "@/lib/supabase/server";
import { mapOrder, mapSeller } from "@/lib/api/map";
import { DEFAULT_SETTINGS } from "@/lib/config";
import { ITEM_COLS, ORDER_COLS } from "@/lib/api/columns";
import type { Order, PlatformSettings, Result, Seller } from "@/lib/types";
import type { Database } from "@/lib/supabase/types";

type OrderRow = Database["public"]["Tables"]["orders"]["Row"];
type ItemRow = Database["public"]["Tables"]["order_items"]["Row"];
type SellerRow = Database["public"]["Tables"]["sellers"]["Row"];

// SELLER_COLS plus the two store fields the dashboard reads, so the store settings no
// longer need their own round trip.
const SELLER_BUNDLE_COLS =
  "id,store_name,owner_name,phone,whatsapp,currency,show_contact_on_tracking,status,created_at,store_slug,store_open";

export type DashboardBundle = {
  orders: Order[];
  seller: Seller;
  store: { slug: string | null; open: boolean };
  settings: PlatformSettings;
};

/**
 * Everything the dashboard needs, in one server action.
 *
 * The page used to fire four actions in parallel (orders, seller, platform settings,
 * store settings) and each one authenticated again on its own, so a single page load
 * cost eight trips to the database. Here the session is checked once and the three
 * reads run together.
 */
export async function dashboardBundleAction(limit = 50): Promise<Result<DashboardBundle>> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "يجب تسجيل الدخول" };

  const safeLimit = Math.min(Math.max(1, Math.floor(Number(limit)) || 50), 1000);

  const [ordersRes, sellerRes, settingsRes] = await Promise.all([
    supabase.from("orders").select(ORDER_COLS).order("created_at", { ascending: false }).limit(safeLimit),
    supabase.from("sellers").select(SELLER_BUNDLE_COLS).eq("id", user.id).maybeSingle(),
    supabase.from("platform_settings_public").select("value").eq("key", "platform").maybeSingle(),
  ]);

  if (ordersRes.error || !ordersRes.data) return { ok: false, error: "تعذر تحميل الطلبات" };
  if (sellerRes.error || !sellerRes.data) return { ok: false, error: "تعذر تحميل بيانات المتجر" };

  const rows = ordersRes.data as OrderRow[];
  const ids = rows.map((row) => row.id);
  const refundedIds = rows.filter((row) => row.payment_status === "refunded").map((row) => row.id);

  let items: ItemRow[] = [];
  const refundStateByOrder = new Map<string, Order["refundState"]>();
  if (ids.length > 0) {
    const [itemsRes, refundsRes] = await Promise.all([
      supabase.from("order_items").select(ITEM_COLS).in("order_id", ids).order("position", { ascending: true }),
      refundedIds.length > 0
        ? supabase.from("order_refunds").select("order_id,state").in("order_id", refundedIds)
        : Promise.resolve({ data: [] as { order_id: string; state: string }[], error: null }),
    ]);
    items = (itemsRes.data ?? []) as ItemRow[];
    // A missing record on a refunded order means a legacy refund and stays treated as completed.
    for (const refund of refundsRes.data ?? []) {
      refundStateByOrder.set(refund.order_id as string, refund.state as Order["refundState"]);
    }
  }

  const sellerRow = sellerRes.data as SellerRow & { store_slug: string | null; store_open: boolean };
  const settingsValue = (settingsRes.data?.value ?? {}) as Partial<PlatformSettings>;

  return {
    ok: true,
    data: {
      orders: rows.map((row) =>
        mapOrder(row, items.filter((item) => item.order_id === row.id), refundStateByOrder.get(row.id) ?? null),
      ),
      seller: mapSeller(sellerRow, user.email ?? ""),
      store: { slug: sellerRow.store_slug ?? null, open: Boolean(sellerRow.store_open) },
      settings: { ...DEFAULT_SETTINGS, ...settingsValue },
    },
  };
}
