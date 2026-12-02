import { toCents } from "@/lib/limits";
import type { Order, Product } from "@/lib/types";

export interface ProfitReport {
  delivered: number;
  returned: number;
  cancelled: number;
  returnRate: number;
  revenue: number;
  cost: number;
  returnedShipping: number;
  net: number;
  missingCost: number;
  byGovernorate: { governorate: string; orders: number; returned: number; rate: number }[];
}

const cents = (n: number) => toCents(n) ?? Math.round(n * 100);

export function buildProfitReport(orders: Order[], products: Product[]): ProfitReport {
  const costByName = new Map(products.filter((p) => p.cost !== undefined).map((p) => [p.name, p.cost as number]));
  let revenue = 0;
  let cost = 0;
  let returnedShipping = 0;
  let missingCost = 0;
  let delivered = 0;
  let returned = 0;
  let cancelled = 0;
  const gov = new Map<string, { orders: number; returned: number }>();

  for (const order of orders) {
    if (order.reviewStatus === "pending" || order.reviewStatus === "rejected") continue;
    if (order.status === "cancelled") {
      cancelled += 1;
      continue;
    }
    const key = order.governorate || "غير محدد";
    const g = gov.get(key) ?? { orders: 0, returned: 0 };
    g.orders += 1;
    if (order.status === "returned") {
      g.returned += 1;
      returned += 1;
      returnedShipping += cents(order.shippingFee ?? 0);
    }
    gov.set(key, g);
    if (order.status === "delivered") {
      delivered += 1;
      // same refund rule as the dashboard: only a completed (or legacy record-less) refund removes the revenue
      if (order.paymentStatus !== "refunded" || order.refundState === "pending" || order.refundState === "failed") {
        revenue += cents(order.total);
      }
      for (const item of order.items) {
        const c = costByName.get(item.name);
        if (c === undefined) missingCost += 1;
        else cost += cents(c) * item.quantity;
      }
    }
  }
  const finished = delivered + returned;
  return {
    delivered,
    returned,
    cancelled,
    returnRate: finished === 0 ? 0 : Math.round((returned / finished) * 1000) / 10,
    revenue: revenue / 100,
    cost: cost / 100,
    returnedShipping: returnedShipping / 100,
    net: (revenue - cost - returnedShipping) / 100,
    missingCost,
    byGovernorate: [...gov.entries()]
      .map(([governorate, v]) => ({ governorate, orders: v.orders, returned: v.returned, rate: v.orders ? Math.round((v.returned / v.orders) * 1000) / 10 : 0 }))
      .sort((a, b) => b.returned - a.returned || b.orders - a.orders),
  };
}

function cell(value: unknown): string {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function ordersToCsv(orders: Order[]): string {
  const head = ["رقم", "التاريخ", "العميل", "الموبايل", "المحافظة", "العنوان", "الحالة", "الدفع", "الإجمالي", "التوصيل", "الخصم", "الأصناف"];
  const rows = orders.map((o) => [
    o.publicId.slice(0, 8),
    o.createdAt.slice(0, 10),
    o.customerName,
    o.customerPhone,
    o.governorate ?? "",
    o.customerAddress ?? "",
    o.status,
    o.paymentStatus,
    o.total,
    o.shippingFee ?? 0,
    o.discount ?? 0,
    o.items.map((i) => `${i.name} x${i.quantity}`).join(" | "),
  ]);
  return "\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}

export interface DashboardStats {
  total: number;
  month: number;
  fresh: number;
  revenue: number;
}

/**
 * Top cards of the merchant dashboard.
 * Revenue counts only accepted orders that are delivered or paid, and never cancelled or returned ones.
 * Refunds (0108): a refunded order keeps counting until its refund record is COMPLETED (the money
 * actually left). Pending and failed refunds still count as revenue; a refunded order with no
 * record (legacy, from before refund records) is treated as completed.
 * "New" counts accepted orders waiting for confirmation, not store orders still waiting for the seller's accept or reject.
 */
export function buildDashboardStats(orders: Order[], monthStart: Date): DashboardStats {
  let revenue = 0;
  let fresh = 0;
  let month = 0;
  for (const order of orders) {
    if (new Date(order.createdAt) >= monthStart) month += 1;
    if (order.reviewStatus === "pending" || order.reviewStatus === "rejected") continue;
    if (order.status === "new") fresh += 1;
    if (order.status === "cancelled" || order.status === "returned") continue;
    if (order.paymentStatus === "refunded" && order.refundState !== "pending" && order.refundState !== "failed") continue;
    // past this point a refunded order has a pending or failed record: the money has not left, so it still counts as paid
    if (order.status === "delivered" || order.paymentStatus === "paid" || order.paymentStatus === "refunded") revenue += cents(order.total);
  }
  return { total: orders.length, month, fresh, revenue: revenue / 100 };
}
