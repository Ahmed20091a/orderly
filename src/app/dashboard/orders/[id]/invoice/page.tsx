"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import { formatDateTime, formatMoney } from "@/lib/utils";
import type { Order, Seller } from "@/lib/types";

export default function InvoicePage() {
  const api = useApi();
  const params = useParams<{ id: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api.getOrder(params.id), api.getSeller()]).then(([o, s]) => {
      if (o.ok) setOrder(o.data);
      else setError(o.error);
      if (s.ok) setSeller(s.data);
    });
  }, [api, params.id]);

  if (error) return <p className="p-8 text-center text-[13px] text-ink-mute">{error}</p>;
  if (!order) return null;
  const currency = seller?.currency ?? "EGP";
  const subtotal = order.items.reduce((sum, i) => sum + Math.round(i.price * 100) * i.quantity, 0) / 100;

  return (
    <div className="mx-auto max-w-2xl p-4 print:p-0">
      <div className="mb-4 flex justify-end print:hidden">
        <Button onClick={() => window.print()}>
          <Printer className="h-4 w-4" />
          طباعة أو حفظ PDF
        </Button>
      </div>
      <article className="surface p-8 print:border-0 print:shadow-none">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h1 className="text-xl font-extrabold text-ink">{seller?.storeName ?? "المتجر"}</h1>
            {seller?.phone ? <p dir="ltr" className="mt-1 text-right text-[12.5px] text-ink-mute">{seller.phone}</p> : null}
          </div>
          <div className="text-left text-[12.5px] text-ink-mute">
            <p className="font-bold text-ink">فاتورة</p>
            <p dir="ltr">#{order.publicId.slice(0, 8)}</p>
            <p>{formatDateTime(order.createdAt)}</p>
          </div>
        </header>
        <section className="grid gap-4 py-5 text-[13px] sm:grid-cols-2">
          <div>
            <p className="text-ink-mute">العميل</p>
            <p className="font-bold text-ink">{order.customerName}</p>
            <p dir="ltr" className="text-right text-ink-soft">{order.customerPhone}</p>
          </div>
          <div>
            <p className="text-ink-mute">عنوان التوصيل</p>
            <p className="font-bold text-ink">{[order.governorate, order.customerAddress].filter(Boolean).join("، ") || "غير مسجل"}</p>
          </div>
        </section>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-slate-200 text-ink-mute">
              <th className="py-2 text-right font-semibold">الصنف</th>
              <th className="py-2 text-center font-semibold">الكمية</th>
              <th className="py-2 text-left font-semibold">السعر</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id} className="border-b border-slate-100">
                <td className="py-2.5 font-semibold text-ink">{item.name}</td>
                <td className="py-2.5 text-center tabular-nums">{item.quantity}</td>
                <td className="py-2.5 text-left tabular-nums">{formatMoney(item.price * item.quantity, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="mr-auto mt-4 max-w-xs space-y-1.5 text-[13px]">
          <div className="flex justify-between"><dt className="text-ink-mute">المنتجات</dt><dd className="tabular-nums">{formatMoney(subtotal, currency)}</dd></div>
          {order.discount ? <div className="flex justify-between"><dt className="text-ink-mute">الخصم</dt><dd className="tabular-nums">- {formatMoney(order.discount, currency)}</dd></div> : null}
          {order.shippingFee ? <div className="flex justify-between"><dt className="text-ink-mute">التوصيل</dt><dd className="tabular-nums">{formatMoney(order.shippingFee, currency)}</dd></div> : null}
          <div className="flex justify-between border-t border-slate-200 pt-2 text-[15px] font-extrabold text-ink"><dt>الإجمالي</dt><dd className="tabular-nums">{formatMoney(order.total, currency)}</dd></div>
        </dl>
        {order.notes ? <p className="mt-6 text-[12px] text-ink-mute">ملاحظات: {order.notes}</p> : null}
      </article>
    </div>
  );
}
