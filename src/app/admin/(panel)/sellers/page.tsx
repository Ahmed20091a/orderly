"use client";

import { useEffect, useState } from "react";
import { Search, ShieldOff, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { formatDate, formatNumber, SELLER_STATUS_LABEL } from "@/lib/utils";
import type { AdminSeller } from "@/lib/types";

export default function AdminSellersPage() {
  const api = useApi();
  const toast = useToast();
  const [sellers, setSellers] = useState<AdminSeller[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<AdminSeller | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const result = await api.adminListSellers();
    if (result.ok) setSellers(result.data);
    else toast.push(result.error, "error");
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  async function toggle() {
    if (!target) return;
    setBusy(true);
    const nextStatus = target.status === "active" ? "suspended" : "active";
    const result = await api.adminSetSellerStatus(target.id, nextStatus);
    setBusy(false);
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    setTarget(null);
    toast.push(nextStatus === "active" ? "تم تفعيل الحساب" : "تم إيقاف الحساب", "success");
    await load();
  }

  const term = search.trim().toLowerCase();
  const visible = sellers.filter(
    (seller) =>
      term === "" ||
      seller.storeName.toLowerCase().includes(term) ||
      seller.ownerName.toLowerCase().includes(term) ||
      seller.email.toLowerCase().includes(term),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-ink">البائعون</h1>
          <p className="mt-1 text-[13px] text-ink-mute">
            {loading ? "جاري التحميل…" : `${formatNumber(visible.length)} حساب`}
          </p>
        </div>
        <div className="relative w-full max-w-xs">
          <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-mute" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="ابحث باسم المتجر أو البريد"
            className="pr-9"
            aria-label="بحث في البائعين"
          />
        </div>
      </div>

      <div className="surface overflow-x-auto">
        <table className="w-full min-w-[560px] text-right">
          <thead className="bg-sand-50 text-[11.5px] uppercase tracking-wide text-ink-mute">
            <tr>
              <th className="px-4 py-3 font-semibold">المتجر</th>
              <th className="hidden px-4 py-3 font-semibold md:table-cell">صاحب المتجر</th>
              <th className="hidden px-4 py-3 font-semibold lg:table-cell">البريد</th>
              <th className="px-4 py-3 font-semibold">الطلبات</th>
              <th className="px-4 py-3 font-semibold">الحالة</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map((seller) => (
              <tr key={seller.id} className="hover:bg-sand-50/60">
                <td className="px-4 py-3">
                  <p className="text-[13px] font-bold text-ink">{seller.storeName}</p>
                  <p className="text-[11px] text-ink-mute">
                    انضم {formatDate(seller.createdAt)}
                  </p>
                </td>
                <td className="hidden px-4 py-3 text-[12.5px] text-ink-soft md:table-cell">
                  {seller.ownerName}
                  <p className="text-[11px] text-ink-mute" dir="ltr">
                    {seller.phone}
                  </p>
                </td>
                <td className="hidden px-4 py-3 text-[12px] text-ink-mute lg:table-cell" dir="ltr">
                  {seller.email}
                </td>
                <td className="px-4 py-3 text-[12.5px] font-semibold text-ink">
                  {formatNumber(seller.ordersCount)}
                </td>
                <td className="px-4 py-3">
                  <Badge
                    tone={
                      seller.status === "active"
                        ? "bg-brand-50 text-brand-700 ring-brand-200"
                        : seller.status === "pending"
                          ? "bg-amber-50 text-amber-800 ring-amber-200"
                          : "bg-rose-50 text-rose-700 ring-rose-200"
                    }
                  >
                    {SELLER_STATUS_LABEL[seller.status]}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-left">
                  <Button
                    size="sm"
                    variant={seller.status === "active" ? "outline" : "primary"}
                    onClick={() => setTarget(seller)}
                    className={seller.status === "active" ? "text-rose-600" : ""}
                  >
                    {seller.status === "active" ? (
                      <>
                        <ShieldOff className="h-3.5 w-3.5" />
                        إيقاف
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-3.5 w-3.5" />
                        تفعيل
                      </>
                    )}
                  </Button>
                </td>
              </tr>
            ))}
            {!loading && visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[13px] text-ink-mute">
                  مفيش نتائج مطابقة.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <p className="text-[11.5px] leading-5 text-ink-mute">
        إيقاف الحساب بيمنع البائع من تسجيل طلبات جديدة، وبيخلي صفحات تتبع طلباته غير متاحة.
      </p>

      <Modal
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        title={target?.status === "active" ? "إيقاف حساب البائع" : "تفعيل حساب البائع"}
        description={
          target?.status === "active"
            ? `هيتوقف ${target?.storeName} من تسجيل طلبات جديدة، وهتتوقف صفحات التتبع الخاصة بطلباته.`
            : `هيرجع ${target?.storeName} يقدر يسجل طلبات ويستقبل طلبات جديدة.`
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setTarget(null)}>
              إلغاء
            </Button>
            <Button
              variant={target?.status === "active" ? "danger" : "primary"}
              loading={busy}
              onClick={toggle}
            >
              تأكيد
            </Button>
          </>
        }
      />
    </div>
  );
}
