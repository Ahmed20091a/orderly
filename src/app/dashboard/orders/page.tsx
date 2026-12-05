"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Download, Plus, Search } from "lucide-react";
import { ordersToCsv } from "@/lib/reports";
import { useToast } from "@/components/ui/toast";
import { PendingOrders } from "@/components/dashboard/pending-orders";
import { OrdersTable } from "@/components/dashboard/orders-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { dashboardBundleAction } from "@/app/actions/dashboard";
import { cn, ORDER_STATUS_LABEL, formatNumber } from "@/lib/utils";
import type { Order, OrderStatus, Seller } from "@/lib/types";

const filters: { value: string; label: string }[] = [
  { value: "all", label: "الكل" },
  ...(Object.keys(ORDER_STATUS_LABEL) as OrderStatus[]).map((status) => ({
    value: status,
    label: ORDER_STATUS_LABEL[status],
  })),
];

export default function OrdersPage() {
  const toast = useToast();
  const [orders, setOrders] = useState<Order[]>([]);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [reload, setReload] = useState(0);
  // Weekly reminder to keep an own copy. Only this device remembers the date; nothing is sent anywhere.
  const [lastCopy, setLastCopy] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("orderly.export.last");
      const n = raw ? Number(raw) : NaN;
      setLastCopy(Number.isFinite(n) ? n : null);
    } catch {
      setLastCopy(null);
    }
  }, []);
  function downloadCsv(rows: Order[], prefix: string) {
    const blob = new Blob([ordersToCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function fullCopy() {
    try {
      downloadCsv(orders, "orderly-all-orders");
      const now = Date.now();
      try {
        window.localStorage.setItem("orderly.export.last", String(now));
      } catch {
        /* private mode */
      }
      setLastCopy(now);
      toast.push("تم تنزيل نسخة كاملة من طلباتك", "success");
    } catch {
      toast.push("تعذر تصدير الملف، جرب تاني", "error");
    }
  }
  const copyDays = lastCopy ? Math.floor((Date.now() - lastCopy) / 86400000) : null;
  const copyDue = !loading && orders.length > 0 && lastCopy !== undefined && (lastCopy === null || (copyDays ?? 0) >= 7);

  useEffect(() => {
    let active = true;
    // One call instead of two: the orders and the seller row come back together.
    dashboardBundleAction().then((result) => {
      if (!active) return;
      if (result.ok) {
        setOrders(result.data.orders);
        setSeller(result.data.seller);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [reload]);

  const pending = useMemo(() => orders.filter((order) => order.reviewStatus === "pending"), [orders]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (order.reviewStatus === "pending") return false;
      const matchesStatus = status === "all" || order.status === status;
      const matchesTerm =
        term === "" ||
        order.customerName.toLowerCase().includes(term) ||
        order.customerPhone.includes(term) ||
        order.publicId.includes(term);
      return matchesStatus && matchesTerm;
    });
  }, [orders, status, search]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-ink">الطلبات</h1>
          <p className="mt-1 text-[13px] text-ink-mute">
            {loading ? "جاري التحميل…" : `${formatNumber(visible.length)} طلب معروض`}
          </p>
        </div>
        <div className="flex gap-2">
        <Button
          variant="outline"
          onClick={() => {
            try {
              const blob = new Blob([ordersToCsv(visible)], { type: "text/csv;charset=utf-8" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
              document.body.appendChild(a);
              a.click();
              a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
              toast.push("تم تنزيل ملف CSV", "success");
            } catch {
              toast.push("تعذر تصدير الملف، جرب تاني", "error");
            }
          }}
          disabled={visible.length === 0}
        >
          <Download className="h-4 w-4" />
          تصدير CSV
        </Button>
        <Link href="/dashboard/orders/new">
          <Button variant="ghost">
            <Plus className="h-4 w-4" />
            تسجيل طلب يدوي
          </Button>
        </Link>
        </div>
      </div>


      {copyDue ? (
        <div role="note" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          <p className="min-w-0 flex-1 leading-6">
            {lastCopy === null ? "لسه ما نزلتش نسخة من طلباتك." : `آخر نسخة نزلتها من ${formatNumber(copyDays ?? 0)} يوم.`} Orderly في تطوير مستمر، فخلي عندك نسخة من طلباتك كل أسبوع.
          </p>
          <Button variant="outline" onClick={fullCopy}>
            <Download className="h-4 w-4" />
            نزّل نسخة كاملة
          </Button>
        </div>
      ) : null}

      <PendingOrders orders={pending} currency={seller?.currency ?? "EGP"} onChanged={() => setReload((n) => n + 1)} />

      <div className="space-y-3">
        <div className="relative max-w-sm">
          <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-mute" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="ابحث بالاسم أو الرقم أو رقم الطلب"
            className="pr-9"
            aria-label="بحث في الطلبات"
          />
        </div>

        <div className="scroll-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {filters.map((filter) => (
            <button
              key={filter.value}
              type="button"
              onClick={() => setStatus(filter.value)}
              className={cn(
                "shrink-0 rounded-full px-3.5 min-h-10 py-2 text-[12px] font-semibold transition",
                status === filter.value
                  ? "bg-ink text-white"
                  : "bg-white text-ink-soft ring-1 ring-inset ring-slate-200 hover:bg-slate-50",
              )}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="surface space-y-3 p-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="h-12 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : (
        <OrdersTable orders={visible} currency={seller?.currency ?? "EGP"} />
      )}
    </div>
  );
}
