"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, ClipboardList, Eye, Package, RotateCcw, Truck, Wallet } from "lucide-react";
import { StatCard } from "@/components/dashboard/stat-card";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { DemoChip } from "@/components/demo/demo-bar";
import { DEMO_STATUSES, useDemoOrders } from "@/components/demo/use-demo-orders";
import { Button } from "@/components/ui/button";
import { ORDER_STATUS_LABEL, cn, formatMoney, formatNumber, timeAgo } from "@/lib/utils";
import type { OrderStatus } from "@/lib/types";

/**
 * The seller side of the demo: the five sample orders, the same table and badges the
 * real dashboard uses, and a status picker that only moves the order in this browser.
 * "رجّع البيانات" puts the five orders back the way they shipped.
 */
export function DemoOrders() {
  const { orders, setStatus, reset, dirty } = useDemoOrders();
  const [filter, setFilter] = useState<"all" | OrderStatus>("all");

  const stats = useMemo(() => {
    const count = (status: OrderStatus) => orders.filter((order) => order.status === status).length;
    return {
      total: orders.length,
      fresh: count("new"),
      preparing: count("preparing"),
      sales: orders.reduce((sum, order) => sum + order.total, 0),
    };
  }, [orders]);

  const visible = useMemo(
    () => (filter === "all" ? orders : orders.filter((order) => order.status === filter)),
    [orders, filter],
  );

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-extrabold text-ink">
            الطلبات
            <DemoChip />
          </h1>
          <p className="mt-1 text-[13px] text-ink-mute">
            {formatNumber(orders.length)} طلبات في المتجر التجريبي · {formatNumber(visible.length)} معروض
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/demo">
            <Button variant="outline">
              <Package className="h-4 w-4" />
              متجر الديمو
            </Button>
          </Link>
          <Link href={`/demo/track/${orders[0]?.publicId ?? ""}`}>
            <Button variant="ghost">
              <Eye className="h-4 w-4" />
              شوف التتبع
            </Button>
          </Link>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-amber-300 bg-amber-50 px-4 py-3">
        <p className="min-w-0 flex-1 text-[12.5px] font-semibold leading-6 text-amber-900">
          غيّر حالة أي طلب وشوفها في صفحة التتبع. التغيير ده في المتصفح بس ومش بيتحفظ ولا بيتبعت لحد.
        </p>
        <Button variant="outline" onClick={reset} disabled={!dirty}>
          <RotateCcw className="h-4 w-4" />
          رجّع البيانات زي ما كانت
        </Button>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="إجمالي الطلبات" value={formatNumber(stats.total)} hint="الشهر ده" icon={ClipboardList} />
        <StatCard label="جديد" value={formatNumber(stats.fresh)} hint="مستني تأكيد" icon={Package} tone="bg-sky-50 text-sky-700" />
        <StatCard label="قيد التحضير" value={formatNumber(stats.preparing)} hint="بيتجهز دلوقتي" icon={Truck} tone="bg-amber-50 text-amber-700" />
        <StatCard
          label="إجمالي المبيعات"
          value={formatMoney(stats.sales, "EGP")}
          hint={`الـ ${formatNumber(stats.total)} طلبات`}
          icon={Wallet}
          tone="bg-brand-50 text-brand-700"
        />
      </div>

      <div className="scroll-thin mt-4 -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <FilterChip active={filter === "all"} onClick={() => setFilter("all")} label={`الكل ${formatNumber(orders.length)}`} />
        {DEMO_STATUSES.filter((status) => ["new", "confirmed", "preparing", "shipped", "delivered"].includes(status)).map((status) => (
          <FilterChip
            key={status}
            active={filter === status}
            onClick={() => setFilter(status)}
            label={`${ORDER_STATUS_LABEL[status]} ${formatNumber(orders.filter((order) => order.status === status).length)}`}
          />
        ))}
      </div>

      {/* Desktop table */}
      <div className="surface mt-3 hidden overflow-hidden md:block">
        <table className="w-full text-right">
          <thead className="bg-sand-50 text-[11.5px] text-ink-mute">
            <tr>
              <th className="px-4 py-3 font-semibold">الطلب</th>
              <th className="px-4 py-3 font-semibold">العميل</th>
              <th className="px-4 py-3 font-semibold">الأصناف</th>
              <th className="px-4 py-3 font-semibold">الإجمالي</th>
              <th className="px-4 py-3 font-semibold">الحالة</th>
              <th className="px-4 py-3 font-semibold">غيّر الحالة</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map((order) => (
              <tr key={order.id} className="transition hover:bg-sand-50/60">
                <td className="px-4 py-3 text-[12.5px] font-bold text-ink" dir="ltr">
                  #{order.publicId}
                </td>
                <td className="px-4 py-3">
                  <p className="text-[13.5px] font-bold text-ink">{order.customerName}</p>
                  <p className="mt-0.5 text-[11.5px] text-ink-mute" dir="ltr">
                    {order.customerPhone}
                  </p>
                </td>
                <td className="px-4 py-3 text-[12.5px] text-ink-soft">{order.items.length} صنف</td>
                <td className="px-4 py-3 text-[13px] font-bold text-ink">{formatMoney(order.total, "EGP")}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={order.status} />
                </td>
                <td className="px-4 py-3">
                  <select
                    aria-label={`حالة الطلب ${order.publicId}`}
                    value={order.status}
                    onChange={(event) => setStatus(order.id, event.target.value as OrderStatus)}
                    className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-[12px] font-semibold text-ink"
                  >
                    {DEMO_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {ORDER_STATUS_LABEL[status]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3 text-left">
                  <Link
                    href={`/demo/track/${order.publicId}`}
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-brand-700 hover:underline"
                  >
                    التتبع
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 ? (
          <p className="p-8 text-center text-[13px] text-ink-mute">مفيش طلبات بالحالة دي.</p>
        ) : null}
      </div>

      {/* Mobile cards */}
      <div className="mt-3 space-y-3 md:hidden">
        {visible.map((order) => (
          <div key={order.id} className="surface p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-bold text-ink">{order.customerName}</p>
                <p className="mt-0.5 text-[11.5px] text-ink-mute" dir="ltr">
                  #{order.publicId} · {order.customerPhone}
                </p>
              </div>
              <StatusBadge status={order.status} />
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
              <span className="text-[11.5px] text-ink-mute">
                {order.items.length} صنف · {timeAgo(order.updatedAt)}
              </span>
              <span className="text-[13px] font-bold text-ink">{formatMoney(order.total, "EGP")}</span>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <select
                aria-label={`حالة الطلب ${order.publicId}`}
                value={order.status}
                onChange={(event) => setStatus(order.id, event.target.value as OrderStatus)}
                className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-2 text-[12px] font-semibold text-ink"
              >
                {DEMO_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {ORDER_STATUS_LABEL[status]}
                  </option>
                ))}
              </select>
              <Link href={`/demo/track/${order.publicId}`}>
                <Button variant="outline" size="sm">
                  التتبع
                  <ArrowLeft className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </div>
          </div>
        ))}
      </div>

      <section className="surface mt-4 flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-[13.5px] font-extrabold text-ink">عايز لوحة زي دي لطلباتك الحقيقية؟</p>
          <p className="mt-1 text-[12px] text-ink-mute">سجّل طلباتك من واتساب وفيسبوك وإنستجرام وابعت لكل عميل رابط تتبع.</p>
        </div>
        <Link href="/register?from=demo">
          <Button size="lg">
            إنشاء حساب مجاني
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
      </section>
    </div>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-h-10 shrink-0 rounded-full px-3.5 py-2 text-[12px] font-semibold transition",
        active ? "bg-ink text-white" : "bg-white text-ink-soft ring-1 ring-inset ring-slate-200 hover:bg-slate-50",
      )}
    >
      {label}
    </button>
  );
}
