"use client";

import { sumMoney } from "@/lib/limits";
import { Meter } from "@/components/ui/meter";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ClipboardList, Plus, ShoppingBag, TrendingUp, Wallet } from "lucide-react";
import { SetupCard } from "@/components/dashboard/setup-card";
import { StoreLinkCard } from "@/components/dashboard/store-link-card";
import { StatCard } from "@/components/dashboard/stat-card";
import { OrdersTable } from "@/components/dashboard/orders-table";
import { useApi } from "@/lib/api";
import { formatMoney, formatNumber } from "@/lib/utils";
import type { Order, Seller } from "@/lib/types";

export default function DashboardPage() {
  const api = useApi();
  const [orders, setOrders] = useState<Order[]>([]);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [limit, setLimit] = useState(50);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([api.listOrders(), api.getSeller(), api.getPlatformSettings()]).then(
      ([ordersResult, sellerResult, settings]) => {
        if (!active) return;
        if (ordersResult.ok) setOrders(ordersResult.data);
        if (sellerResult.ok) setSeller(sellerResult.data);
        setLimit(settings.freePlanMonthlyOrders);
        setLoading(false);
      },
    );
    return () => {
      active = false;
    };
  }, [api]);

  const stats = useMemo(() => {
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const monthOrders = orders.filter((order) => new Date(order.createdAt) >= monthStart);
    const revenueParts = orders
      .filter((order) => order.status === "delivered" || order.paymentStatus === "paid")
      .map((order) => order.total);
    return {
      total: orders.length,
      month: monthOrders.length,
      fresh: orders.filter((order) => order.status === "new").length,
      revenue: sumMoney(revenueParts),
    };
  }, [orders]);

  const currency = seller?.currency ?? "EGP";
  const usage = Math.min(100, Math.round((stats.month / Math.max(limit, 1)) * 100));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-ink">
            أهلاً {seller?.ownerName?.split(" ")[0] ?? "بيك"}
          </h1>
          <p className="mt-1 text-[13px] text-ink-mute">ده ملخص متجرك النهارده.</p>
        </div>
        <Link href="/dashboard/orders/new" className="text-[12.5px] font-semibold text-ink-mute underline-offset-4 hover:text-brand-700 hover:underline">
          تسجيل طلب يدوي
        </Link>
      </div>

      <SetupCard />

      <StoreLinkCard />

      <div className="stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="إجمالي الطلبات"
          value={loading ? "—" : formatNumber(stats.total)}
          count={loading ? undefined : { value: stats.total, format: formatNumber }}
          icon={ClipboardList}
          hint="كل الطلبات المسجلة"
        />
        <StatCard
          label="طلبات الشهر"
          value={loading ? "—" : formatNumber(stats.month)}
          count={loading ? undefined : { value: stats.month, format: formatNumber }}
          icon={ShoppingBag}
          tone="bg-sky-50 text-sky-700"
          hint={`من حد ${formatNumber(limit)} طلب`}
        />
        <StatCard
          label="طلبات جديدة"
          value={loading ? "—" : formatNumber(stats.fresh)}
          count={loading ? undefined : { value: stats.fresh, format: formatNumber }}
          icon={TrendingUp}
          tone="bg-amber-50 text-amber-700"
          hint="محتاجة تأكيد"
        />
        <StatCard
          label="قيمة الطلبات المدفوعة"
          value={loading ? "—" : formatMoney(stats.revenue, currency)}
          count={loading ? undefined : { value: stats.revenue, format: (n) => formatMoney(n, currency) }}
          icon={Wallet}
          tone="bg-brand-50 text-brand-700"
          hint="مدفوع أو تم تسليمه"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-ink">أحدث الطلبات</h2>
            <Link
              href="/dashboard/orders"
              className="flex items-center gap-1 text-[12.5px] font-semibold text-brand-700 hover:underline"
            >
              كل الطلبات
              <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
          </div>
          {loading ? (
            <div className="surface space-y-3 p-4">
              {[0, 1, 2].map((index) => (
                <div key={index} className="h-12 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : (
            <OrdersTable orders={orders.slice(0, 5)} currency={currency} />
          )}
        </div>

        <div className="space-y-4">
          <div className="surface p-5">
            <h2 className="text-[14px] font-bold text-ink">استهلاك الخطة المجانية</h2>
            <p className="mt-1 text-[12px] text-ink-mute">
              {formatNumber(stats.month)} من {formatNumber(limit)} طلب هذا الشهر
            </p>
            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
              <Meter percent={usage} className="bg-brand-600" />
            </div>
            <p className="mt-3 text-[11.5px] leading-5 text-ink-mute">
              لما توصل للحد، الطلبات الجديدة بتتوقف لحد بداية الشهر اللي بعده.
            </p>
          </div>

          <div className="surface p-5">
            <h2 className="text-[14px] font-bold text-ink">روابط سريعة</h2>
            <div className="mt-3 space-y-2">
              <Link
                href="/dashboard/orders/new"
                className="flex items-center justify-between rounded-xl bg-sand-50 px-3 py-2.5 text-[12.5px] font-semibold text-ink-soft transition hover:bg-brand-50 hover:text-brand-800"
              >
                تسجيل طلب يدوي
                <Plus className="h-4 w-4" />
              </Link>
              <Link
                href="/dashboard/settings"
                className="flex items-center justify-between rounded-xl bg-sand-50 px-3 py-2.5 text-[12.5px] font-semibold text-ink-soft transition hover:bg-brand-50 hover:text-brand-800"
              >
                بيانات المتجر
                <ArrowLeft className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
