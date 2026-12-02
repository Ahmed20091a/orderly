"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Package, Store } from "lucide-react";
import { Logo } from "@/components/site/navbar";
import { ThemeToggle } from "@/components/site/theme-toggle";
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

  const [confirming, setConfirming] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [deleteError, setDeleteError] = useState("");
  async function deleteAccount() {
    setDeleteError("");
    const r = await api.deleteCustomerAccount(confirmEmail);
    if (!r.ok) {
      setDeleteError(r.error);
      return;
    }
    router.replace("/account/login");
  }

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
        <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
          <Link href="/" aria-label="Orderly" className="inline-flex min-h-11 items-center">
            <Logo />
          </Link>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Link href="/stores" className="hidden rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-ink-soft hover:text-ink min-[420px]:inline">
              المتاجر
            </Link>
            <Button variant="ghost" size="sm" onClick={signOut} aria-label="خروج">
              <LogOut className="h-4 w-4" />
              <span className="hidden min-[420px]:inline">خروج</span>
            </Button>
          </div>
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
            <p className="mt-1 text-[13px] text-ink-mute">الطلبات اللي تبعتها وانت مسجل دخول هتظهر هنا مع حالتها ورابط التتبع.</p>
            <Link href="/stores" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-[13.5px] font-bold text-white hover:bg-brand-700">
              <Store className="h-4 w-4" />
              تصفّح المتاجر
            </Link>
            <p className="mt-3 text-[12px] text-ink-mute">معاك رابط متجر؟ افتحه وهتلاقي نفسك مسجل دخول جاهز تطلب.</p>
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
        <section className="mt-10 rounded-xl border border-slate-200 p-4">
          <h2 className="text-[13.5px] font-extrabold text-ink">حذف الحساب</h2>
          <p className="mt-1 text-[12.5px] leading-6 text-ink-mute">
            هنمسح اسمك ورقمك وعنوانك من طلباتك القديمة وهنقفل الحساب. الطلبات نفسها بتفضل عند المتاجر من غير بياناتك. مش بيترجع.
          </p>
          {confirming ? (
            <div className="mt-3 space-y-2">
              <label htmlFor="del-email" className="block text-[12.5px] font-semibold text-ink">
                اكتب بريدك الإلكتروني للتأكيد
              </label>
              <input
                id="del-email"
                type="email"
                dir="ltr"
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[13px]"
              />
              {deleteError ? <p className="text-[12.5px] text-rose-600" role="alert">{deleteError}</p> : null}
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setConfirming(false)}>
                  رجوع
                </Button>
                <Button size="sm" onClick={deleteAccount}>
                  احذف حسابي نهائيًا
                </Button>
              </div>
            </div>
          ) : (
            <Button className="mt-3" variant="outline" size="sm" onClick={() => setConfirming(true)}>
              حذف حسابي
            </Button>
          )}
        </section>
      </div>
    </div>
  );
}
