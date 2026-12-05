"use client";

import { buildDashboardStats } from "@/lib/reports";
import { Meter } from "@/components/ui/meter";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ClipboardList, CreditCard, ExternalLink, FileText, Link2, MessageCircle, Package, Plus, Settings, ShoppingBag, ShoppingCart, Tag, TrendingUp, Wallet } from "lucide-react";
import { SetupRedirect } from "@/components/dashboard/setup-redirect";
import { StatCard } from "@/components/dashboard/stat-card";
import { OrdersTable } from "@/components/dashboard/orders-table";
import { dashboardBundleAction } from "@/app/actions/dashboard";
import { cn, formatMoney, formatNumber } from "@/lib/utils";
import type { Order, Seller } from "@/lib/types";

export default function DashboardPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [limit, setLimit] = useState(50);
  const [storeSlug, setStoreSlug] = useState<string>("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    // One call for the whole page. It used to be four actions in parallel, each of which
    // authenticated on its own: eight trips to the database for one dashboard load.
    dashboardBundleAction().then((result) => {
      if (!active) return;
      if (result.ok) {
        setOrders(result.data.orders);
        setSeller(result.data.seller);
        setStoreSlug(result.data.store.slug ?? "");
        setLimit(result.data.settings.freePlanMonthlyOrders);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const stats = useMemo(() => {
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    return buildDashboardStats(orders, monthStart);
  }, [orders]);

  const currency = seller?.currency ?? "EGP";
  const shortcuts = [
    { href: "/dashboard/orders/new", label: "طلب جديد", hint: "سجّل طلب يدوي من المحادثة أو التليفون", icon: Plus, primary: true },
    { href: "/dashboard/orders", label: "الطلبات", hint: "كل الطلبات وحالاتها", icon: ClipboardList, badge: loading ? undefined : formatNumber(stats.total) },
    { href: "/dashboard/store#products", label: "المنتجات", hint: "أضف منتج، سعر، صورة ومخزون", icon: Package },
    { href: "/dashboard/setup", label: "رابط المتجر والمشاركة", hint: "انسخ الرابط أو ابعته للعملاء", icon: Link2 },
    { href: storeSlug ? `/s/${storeSlug}` : "/dashboard/store", label: "معاينة صفحة المتجر", hint: "شوف متجرك زي ما العميل بيشوفه", icon: ExternalLink, external: Boolean(storeSlug) },
    { href: "/dashboard/offers", label: "الشحن والعروض", hint: "سعر التوصيل لكل محافظة والخصومات", icon: Tag },
    { href: "/dashboard/connections", label: "واتساب والربط", hint: "استقبال الطلبات من واتساب والمتاجر", icon: MessageCircle },
    { href: "/dashboard/gateways", label: "بوابات الدفع", hint: "فعّل الدفع الإلكتروني أو خليه عند الاستلام", icon: CreditCard },
    { href: "/dashboard/leads", label: "سلات متروكة", hint: "عملاء بدأوا طلب ومكملوش", icon: ShoppingCart },
    { href: "/dashboard/profit", label: "الأرباح والتقارير", hint: "الربح الصافي وتكلفة الشحن", icon: TrendingUp },
    { href: "/dashboard/orders", label: "الفواتير", hint: "اطبع أو حمّل فاتورة أي طلب", icon: FileText },
    { href: "/dashboard/settings", label: "الإعدادات والمساعدة", hint: "بيانات المتجر، الدعم، ومساعدة Orderly", icon: Settings },
  ];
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

      <SetupRedirect />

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

      <section aria-labelledby="shortcuts-h" className="space-y-3">
        <div>
          <h2 id="shortcuts-h" className="text-[15px] font-bold text-ink">كل حاجة في متجرك</h2>
          <p className="mt-1 text-[12.5px] text-ink-mute">اختصارات لكل ميزة، بدل ما تدور عليها في القوايم.</p>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {shortcuts.map((item) => {
            const Icon = item.icon;
            const inner = (
              <>
                <span
                  className={cn(
                    "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
                    item.primary ? "bg-white/20 text-white" : "bg-brand-50 text-brand-700",
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className={cn("text-[13.5px] font-extrabold", item.primary ? "text-white" : "text-ink")}>{item.label}</span>
                    {item.badge ? (
                      <span className="rounded-full bg-sand-100 px-2 py-0.5 text-[10.5px] font-bold text-ink-soft">{item.badge}</span>
                    ) : null}
                  </span>
                  <span className={cn("mt-1 block text-[11.5px] leading-5", item.primary ? "text-brand-100" : "text-ink-mute")}>{item.hint}</span>
                </span>
              </>
            );
            const cls = cn(
              "flex items-start gap-3 rounded-2xl border p-3.5 transition",
              item.primary
                ? "border-brand-700 bg-brand-600 hover:bg-brand-700"
                : "border-slate-200/80 bg-white hover:border-brand-200 hover:bg-brand-50/40",
            );
            return item.external ? (
              <a key={item.label} href={item.href} target="_blank" rel="noopener noreferrer" className={cls}>
                {inner}
              </a>
            ) : (
              <Link key={item.label} href={item.href} className={cls}>
                {inner}
              </Link>
            );
          })}
        </div>
      </section>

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
