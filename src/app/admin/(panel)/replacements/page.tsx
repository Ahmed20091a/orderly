"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { formatMoney } from "@/lib/utils";
import { REPLACEMENT_REASONS, type AdminOrderLookup, type ReplacementReason } from "@/lib/types";

export default function ReplacementsPage() {
  const api = useApi();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [order, setOrder] = useState<AdminOrderLookup | null>(null);
  const [reason, setReason] = useState<ReplacementReason>("wrong_order");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState("");

  async function find(event: React.FormEvent) {
    event.preventDefault();
    setCreated("");
    setOrder(null);
    setBusy(true);
    const r = await api.adminLookupOrder(code);
    setBusy(false);
    if (!r.ok) return toast.push(r.error, "error");
    setOrder(r.data);
  }

  async function create() {
    if (!order) return;
    setBusy(true);
    const r = await api.adminCreateReplacement(order.publicId, reason);
    setBusy(false);
    if (!r.ok) return toast.push(r.error, "error");
    setCreated(r.data.publicId);
    setOrder({ ...order, replacedBy: r.data.publicId });
    toast.push("تم إنشاء الطلب البديل", "success");
  }

  return (
    <div className="min-w-0 max-w-2xl space-y-5">
      <div>
        <h1 className="text-xl font-extrabold text-ink">طلبات بديلة مجانية</h1>
        <p className="mt-1 text-[13px] leading-6 text-ink-mute">
          لو حصل خطأ في طلب أو في التتبع، اعمل طلب بديل بنفس البيانات والأصناف وبدون أي مبلغ. البديل مربوط بالطلب الأصلي، وكل عملية بتتسجل في سجل العمليات. الطلب الواحد له بديل واحد فقط، والبديل مبيتحسبش ضمن حد الطلبات الشهري.
        </p>
      </div>

      <form onSubmit={find} className="surface flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[200px] flex-1">
          <Label htmlFor="code" hint="أول 8 حروف على الأقل من كود تتبع الطلب">
            كود تتبع الطلب الأصلي
          </Label>
          <Input id="code" dir="ltr" maxLength={48} value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" />
        </div>
        <Button type="submit" disabled={busy || code.trim().length < 8}>
          بحث
        </Button>
      </form>

      {order ? (
        <div className="surface space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[14px] font-extrabold text-ink">{order.storeName}</p>
            <span dir="ltr" className="text-[12px] text-ink-mute">{order.publicId.slice(0, 8)}</span>
          </div>
          <p className="text-[13px] text-ink-soft">
            العميل: {order.customerName} · الإجمالي {formatMoney(order.total, "EGP")}
          </p>
          <ul className="space-y-1 text-[13px] text-ink-soft">
            {order.items.map((item, i) => (
              <li key={i}>
                {item.name} × {item.quantity}
              </li>
            ))}
          </ul>
          {order.replacedBy ? (
            <p className="rounded-xl bg-sand-100 p-3 text-[13px] text-ink-soft">
              {created ? "تم إنشاء البديل" : "الطلب ده له بديل بالفعل"}: <span dir="ltr" className="font-bold">{order.replacedBy.slice(0, 8)}</span>
            </p>
          ) : order.isReplacement ? (
            <p className="rounded-xl bg-sand-100 p-3 text-[13px] text-ink-soft">ده طلب بديل، اعمل البديل من الطلب الأصلي.</p>
          ) : (
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[180px]">
                <Label htmlFor="reason">السبب</Label>
                <Select id="reason" value={reason} onChange={(e) => setReason(e.target.value as ReplacementReason)}>
                  {Object.entries(REPLACEMENT_REASONS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </Select>
              </div>
              <Button onClick={() => void create()} disabled={busy}>
                <RefreshCw className="h-4 w-4" />
                إنشاء طلب بديل مجاني
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
