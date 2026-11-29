"use client";

import { useState } from "react";
import { Check, Inbox, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import { useToast } from "@/components/ui/toast";
import { formatMoney, timeAgo } from "@/lib/utils";
import type { Order } from "@/lib/types";

/** Orders from the public store wait here until the seller accepts or rejects them. */
export function PendingOrders({
  orders,
  currency,
  onChanged,
}: {
  orders: Order[];
  currency: string;
  onChanged: () => void;
}) {
  const api = useApi();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  async function decide(order: Order, decision: "accept" | "reject") {
    setBusy(order.id);
    const result = await api.reviewOrder(order.id, decision);
    setBusy(null);
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    toast.push(decision === "accept" ? "تم قبول الطلب" : "تم رفض الطلب", "success");
    onChanged();
  }

  if (orders.length === 0) return null;

  return (
    <section aria-labelledby="pending-title" className="surface border-amber-200 bg-amber-50/40 p-4">
      <h2 id="pending-title" className="flex items-center gap-2 text-[14px] font-extrabold text-ink">
        <Inbox className="h-4 w-4 text-amber-600" />
        طلبات من المتجر بانتظار مراجعتك ({orders.length})
      </h2>
      <p className="mt-1 text-[12px] text-ink-mute">
        الطلب مش بيتحسب من حد الخطة ولا بيدخل في التقارير غير لما تقبله.
      </p>
      <ul className="mt-3 space-y-3">
        {orders.map((order) => (
          <li key={order.id} className="rounded-xl bg-white p-3.5 ring-1 ring-slate-200">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13.5px] font-bold text-ink">{order.customerName}</p>
                <p className="text-[12px] text-ink-mute" dir="ltr">
                  {order.customerPhone}
                </p>
                {order.customerAddress ? (
                  <p className="mt-1 text-[12px] text-ink-soft">{order.customerAddress}</p>
                ) : null}
                {order.notes ? <p className="mt-1 text-[12px] text-ink-mute">ملاحظات: {order.notes}</p> : null}
              </div>
              <div className="text-left">
                <p className="text-[14px] font-extrabold text-ink">{formatMoney(order.total, currency)}</p>
                <p className="text-[11px] text-ink-mute">{timeAgo(order.createdAt)}</p>
              </div>
            </div>
            <ul className="mt-2 space-y-0.5 text-[12.5px] text-ink-soft">
              {order.items.map((item) => (
                <li key={item.id}>
                  {item.quantity} × {item.name}
                </li>
              ))}
            </ul>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => decide(order, "accept")} loading={busy === order.id} disabled={busy !== null}>
                <Check className="h-4 w-4" />
                قبول
              </Button>
              <Button size="sm" variant="outline" onClick={() => decide(order, "reject")} disabled={busy !== null}>
                <X className="h-4 w-4" />
                رفض
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
