"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { adminPaymentExceptionsAction, adminReviewPaymentAction, type PaymentException } from "@/app/actions/admin-payments";
import { formatDateTime } from "@/lib/utils";

const KIND: Record<PaymentException["outcome"], string> = {
  duplicate_paid: "دفع مكرر (العميل اتحاسب مرتين)",
  amount_mismatch: "المبلغ المدفوع مختلف عن إجمالي الطلب",
  order_closed: "دفع وصل لطلب مرفوض أو ملغي",
  order_mismatch: "الدفع بيشير لطلب Paymob مختلف",
  currency_mismatch: "الدفع بعملة غير عملة المتجر",
};
const STATE: Record<string, string> = { open: "مفتوح", refund_requested: "اتطلب استرداد", refunded: "اتسترد", kept: "اتقبل" };
const egp = (c: number) => (c / 100).toFixed(2);

export default function AdminPaymentsPage() {
  const [rows, setRows] = useState<PaymentException[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const r = await adminPaymentExceptionsAction();
    if (r.ok) setRows(r.data);
    else setError(r.error);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function review(id: string, state: "refund_requested" | "refunded" | "kept") {
    setBusy(id);
    const r = await adminReviewPaymentAction(id, state);
    setBusy("");
    if (!r.ok) setError(r.error);
    else {
      setError("");
      await load();
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">مراجعة المدفوعات</h1>
        <p className="mt-1 text-[13px] text-ink-mute">
          مدفوعات فلوسها وصلت لكن الطلب مش مدفوع أو اتدفع مرتين. الاسترداد بيتم من لوحة Paymob، وهنا بتسجل القرار.
        </p>
      </div>
      {error ? <div className="surface p-4 text-center text-[13px] font-semibold text-rose-600">{error}</div> : null}
      <ul className="surface divide-y divide-slate-100">
        {rows.length === 0 ? <li className="p-6 text-center text-[13px] text-ink-mute">مفيش مدفوعات محتاجة مراجعة</li> : null}
        {rows.map((r) => (
          <li key={r.id} className="space-y-2 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="bg-amber-50 text-amber-700 ring-amber-200">{KIND[r.outcome]}</Badge>
              <span className="text-[11.5px] font-bold text-ink">{STATE[r.state ?? "open"]}</span>
              <span className="text-[11px] text-ink-mute">{formatDateTime(r.created_at)}</span>
            </div>
            <p className="text-[12px] text-ink" dir="ltr">
              paid {egp(r.amount_cents)} EGP / order total {egp(r.expected_cents)} EGP · order {r.order_ref} · txn {r.txn}
              {r.paymob_order_id ? ` · paymob order ${r.paymob_order_id}` : ""}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy === r.id} onClick={() => review(r.id, "refund_requested")}>اتطلب استرداد</Button>
              <Button disabled={busy === r.id} onClick={() => review(r.id, "refunded")}>اتسترد</Button>
              <Button disabled={busy === r.id} onClick={() => review(r.id, "kept")}>قبول بدون استرداد</Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
