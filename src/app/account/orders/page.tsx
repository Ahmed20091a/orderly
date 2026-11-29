"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Package } from "lucide-react";
import { Logo } from "@/components/site/navbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import { ORDER_STATUS_LABEL, ORDER_STATUS_TONE, formatDateTime, formatMoney } from "@/lib/utils";
import type { CustomerOrder, Session } from "@/lib/types";

const REVIEW_LABEL = { pending: "بانتظار موافقة المتجر", accepted: "اتقبل", rejected: "المتجر رفض الطلب" } as const;

export default function CustomerOrdersPage() {
  const api = useApi();
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api.getSession().then(async (value) => {
      if (!active) return;
      if (!value || !value.isCustomer) {
        router.replace("/account/login");
        return;
      }
      setSession(value);
      const result = await api.customerOrders();
      if (!active) return;
      if (result.ok) setOrders(result.data);
      else setError(result.error);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [api, router]);

  async function signOut() {
    await api.signOut();
    router.replace("/account/login");
  }

  if (!session) {
    return (
      <div className="grid min-h-screen place-items-center bg-sand-50">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-sand-50">
      <div className="mx-auto max-w-2xl px-4 py-8">
        <header className="flex items-center justify-between">
          <Link href="/" aria-label="Orderly">
            <Logo />
          </Link>
          <Button variant="ghost" size="sm" onClick={signOut}>
            <LogOut className="h-4 w-4" />
            خروج
          </Button>
        </header>
        <h1 className="mt-6 text-xl font-extrabold text-ink">طلباتي</h1>
        <p className="mt-1 text-[12.5px] text-ink-mute" dir="ltr">
          {session.email}
        </p>

        {error ? <p className="mt-4 text-[13px] text-rose-600">{error}</p> : null}
        {loading ? (
          <div className="surface mt-4 h-24 animate-pulse" />
        ) : orders.length === 0 ? (
          <div className="surface mt-4 p-10 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-ink-mute">
              <Package className="h-6 w-6" />
            </span>
            <p className="mt-3 text-[15px] font-bold text-ink">لسه مفيش طلبات</p>
            <p className="mt-1 text-[13px] text-ink-mute">الطلبات اللي تبعتها وانت مسجل دخول هتظهر هنا.</p>
          </div>
        ) : (
          <ul className="mt-4 space-y-3">
            {orders.map((order) => (
              <li key={order.publicId} className="surface p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-[14px] font-extrabold text-ink">{order.storeName}</p>
                    <p className="text-[11.5px] text-ink-mute">{formatDateTime(order.createdAt)}</p>
                  </div>
                  <p className="text-[14px] font-extrabold text-ink">{formatMoney(order.total, order.currency)}</p>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge tone={order.reviewStatus === "pending" ? "bg-amber-50 text-amber-700 ring-amber-200" : order.reviewStatus === "rejected" ? "bg-rose-50 text-rose-700 ring-rose-200" : ORDER_STATUS_TONE[order.status]}>
                    {order.reviewStatus === "accepted" ? ORDER_STATUS_LABEL[order.status] : REVIEW_LABEL[order.reviewStatus]}
                  </Badge>
                </div>
                <ul className="mt-2 text-[12.5px] text-ink-soft">
                  {order.items.map((item, index) => (
                    <li key={index}>
                      {item.quantity} × {item.name}
                    </li>
                  ))}
                </ul>
                <Link href={`/track/${order.publicId}`} className="mt-3 inline-block text-[12.5px] font-semibold text-brand-700 hover:underline">
                  تفاصيل التتبع
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
