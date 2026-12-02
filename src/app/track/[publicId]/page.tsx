"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BadgeCheck,
  Check,
  Clock,
  MessageCircle,
  Package,
  ShieldCheck,
  Store,
  Truck,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import {
  DELIVERY_STATUS_LABEL,
  ORDER_STATUS_FLOW,
  ORDER_STATUS_LABEL,
  PAYMENT_STATUS_LABEL,
  formatDateTime,
  formatMoney,
  whatsappShareLink,
} from "@/lib/utils";
import type { PublicOrder } from "@/lib/types";

export default function TrackOrderPage() {
  const api = useApi();
  const params = useParams<{ publicId: string }>();
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    api
      .getPublicOrder(params.publicId)
      .then((result) => {
        if (!alive) return;
        if (result.ok) setOrder(result.data);
        else setError(result.error);
        setLoading(false);
      })
      .catch(() => {
        // A failed or dropped action call must never leave the spinner running forever.
        if (!alive) return;
        setError("تعذر تحميل الطلب، جرب تاني");
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, params.publicId]);

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-sand-50 px-4">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="grid min-h-screen place-items-center bg-sand-50 px-4">
        <div className="surface max-w-sm p-8 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-600">
            <Package className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-[16px] font-extrabold text-ink">الطلب غير متاح</h1>
          <p className="mt-2 text-[12.5px] leading-6 text-ink-mute">
            {error || "الرابط غير صحيح أو الطلب اتشال. تأكد من الرابط اللي وصلك من المتجر."}
          </p>
        </div>
      </div>
    );
  }

  const flowIndex = ORDER_STATUS_FLOW.indexOf(order.status);
  const cancelled = order.reviewStatus === "rejected" || order.status === "cancelled" || order.status === "returned";
  const deliveryFailed = order.deliveryStatus === "failed";

  return (
    <div className="min-h-screen bg-sand-50">
      <div className="mx-auto max-w-xl px-4 py-8">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-600 text-white">
              <Store className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[14px] font-extrabold text-ink">{order.storeName}</p>
              <p className="text-[11px] text-ink-mute">صفحة متابعة الطلب</p>
            </div>
          </div>
          <Badge tone="bg-white text-ink-soft ring-slate-200">
            <ShieldCheck className="h-3 w-3" />
            رابط خاص
          </Badge>
        </div>

        <div className="surface mt-5 overflow-hidden">
          <div className="border-b border-slate-100 bg-gradient-to-l from-brand-50 to-white p-5">
            <p className="text-[11.5px] font-semibold text-ink-mute">حالة الطلب</p>
            <div className="mt-1 flex items-center gap-2">
              <h1 className="text-[20px] font-extrabold text-ink">
                {order.reviewStatus === "pending"
                  ? "بانتظار موافقة المتجر"
                  : order.reviewStatus === "rejected"
                    ? "المتجر رفض الطلب"
                    : ORDER_STATUS_LABEL[order.status]}
              </h1>
              <Badge
                tone={
                  cancelled
                    ? "bg-rose-50 text-rose-700 ring-rose-200"
                    : "bg-brand-50 text-brand-700 ring-brand-200"
                }
              >
                {cancelled ? "متوقف" : order.reviewStatus === "pending" ? "قيد المراجعة" : "جاري التنفيذ"}
              </Badge>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-ink-mute">
              <Clock className="h-3.5 w-3.5" />
              آخر تحديث {formatDateTime(order.updatedAt)}
            </p>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between gap-1">
              {ORDER_STATUS_FLOW.map((status, index) => {
                const failedStep = deliveryFailed && !cancelled && status === "delivered";
                const done = flowIndex >= index && !cancelled && !failedStep;
                return (
                  <div key={status} className="flex flex-1 flex-col items-center gap-1.5">
                    <div
                      className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ${
                        done ? "bg-brand-600 text-white" : failedStep ? "bg-rose-600 text-white" : "bg-slate-100 text-ink-mute"
                      }`}
                    >
                      {done ? <Check className="h-3.5 w-3.5" /> : failedStep ? <X className="h-3.5 w-3.5" /> : index + 1}
                    </div>
                    <span
                      className={`text-center text-[10px] font-semibold ${
                        done ? "text-brand-800" : failedStep ? "text-rose-700" : "text-ink-mute"
                      }`}
                    >
                      {ORDER_STATUS_LABEL[status]}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-sand-50 p-3">
                <p className="flex items-center gap-1 text-[10.5px] text-ink-mute">
                  <Truck className="h-3 w-3" />
                  التوصيل
                </p>
                <p className="mt-1 text-[12.5px] font-bold text-ink">
                  {DELIVERY_STATUS_LABEL[order.deliveryStatus]}
                </p>
              </div>
              <div className="rounded-xl bg-sand-50 p-3">
                <p className="flex items-center gap-1 text-[10.5px] text-ink-mute">
                  <BadgeCheck className="h-3 w-3" />
                  الدفع
                </p>
                <p className="mt-1 text-[12.5px] font-bold text-ink">
                  {PAYMENT_STATUS_LABEL[order.paymentStatus]}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="surface mt-4 p-5">
          <h2 className="text-[14px] font-bold text-ink">تفاصيل الطلب</h2>
          <p className="mt-1 text-[11.5px] text-ink-mute">
            باسم {order.customerName} · {formatDateTime(order.createdAt)}
          </p>
          <div className="mt-3 space-y-2">
            {order.items.map((item, index) => (
              <div
                key={`${item.name}-${index}`}
                className="flex items-center justify-between rounded-xl bg-sand-50 px-3 py-2.5"
              >
                <p className="text-[12.5px] font-semibold text-ink">{item.name}</p>
                <span className="text-[12px] font-bold text-ink-soft">× {item.quantity}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3">
            <span className="text-[13px] font-bold text-ink">الإجمالي</span>
            <span className="text-[17px] font-extrabold text-brand-700">
              {formatMoney(order.total, order.currency)}
            </span>
          </div>
        </div>

        {order.storePhone ? (
          <a
            href={whatsappShareLink(
              order.storePhone,
              `أهلاً، بستفسر عن طلبي رقم ${order.publicId.slice(0, 8)}`,
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 block"
          >
            <Button className="w-full" size="lg">
              <MessageCircle className="h-4 w-4" />
              تواصل مع المتجر على واتساب
            </Button>
          </a>
        ) : null}

        <p className="mt-5 text-center text-[10.5px] leading-5 text-ink-mute">
          الصفحة دي بتتعرض من Orderly. متشاركهاش مع حد غير لو محتاج.
        </p>
      </div>
    </div>
  );
}
