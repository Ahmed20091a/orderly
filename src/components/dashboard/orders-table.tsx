"use client";

import Link from "next/link";
import { ChevronLeft, Phone } from "lucide-react";
import { StatusBadge } from "./status-badge";
import { formatMoney, timeAgo } from "@/lib/utils";
import type { Order } from "@/lib/types";

export function OrdersTable({ orders, currency }: { orders: Order[]; currency: string }) {
  if (orders.length === 0) {
    return (
      <div className="surface p-10 text-center">
        <p className="text-[15px] font-bold text-ink">مفيش طلبات هنا</p>
        <p className="mt-1 text-[13px] text-ink-mute">جرّب تغيّر الفلتر أو سجّل طلب جديد.</p>
      </div>
    );
  }

  return (
    <>
      {/* Desktop table */}
      <div className="surface hidden overflow-hidden md:block">
        <table className="w-full text-right">
          <thead className="bg-sand-50 text-[11.5px] uppercase tracking-wide text-ink-mute">
            <tr>
              <th className="px-4 py-3 font-semibold">العميل</th>
              <th className="px-4 py-3 font-semibold">الحالة</th>
              <th className="px-4 py-3 font-semibold">الأصناف</th>
              <th className="px-4 py-3 font-semibold">الإجمالي</th>
              <th className="px-4 py-3 font-semibold">آخر تحديث</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {orders.map((order) => (
              <tr key={order.id} className="group transition hover:bg-sand-50/60">
                <td className="px-4 py-3">
                  <Link href={`/dashboard/orders/${order.id}`} className="block">
                    <p className="text-[13.5px] font-bold text-ink">{order.customerName}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-[11.5px] text-ink-mute" dir="ltr">
                      <Phone className="h-3 w-3" />
                      {order.customerPhone}
                    </p>
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={order.status} />
                </td>
                <td className="px-4 py-3 text-[12.5px] text-ink-soft">
                  {order.items.length} صنف
                </td>
                <td className="px-4 py-3 text-[13px] font-bold text-ink">
                  {formatMoney(order.total, currency)}
                </td>
                <td className="px-4 py-3 text-[12px] text-ink-mute">{timeAgo(order.updatedAt)}</td>
                <td className="px-4 py-3 text-left">
                  <Link
                    href={`/dashboard/orders/${order.id}`}
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-brand-700 opacity-0 transition group-hover:opacity-100"
                  >
                    تفاصيل
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <div className="space-y-3 md:hidden">
        {orders.map((order) => (
          <Link
            key={order.id}
            href={`/dashboard/orders/${order.id}`}
            className="surface block p-4 transition active:scale-[.995]"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[13.5px] font-bold text-ink">{order.customerName}</p>
                <p className="mt-0.5 text-[11.5px] text-ink-mute" dir="ltr">
                  {order.customerPhone}
                </p>
              </div>
              <StatusBadge status={order.status} />
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
              <span className="text-[11.5px] text-ink-mute">
                {order.items.length} صنف · {timeAgo(order.updatedAt)}
              </span>
              <span className="text-[13px] font-bold text-ink">
                {formatMoney(order.total, currency)}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
