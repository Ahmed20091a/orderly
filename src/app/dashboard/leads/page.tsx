"use client";

import { useCallback, useEffect, useState } from "react";
import { MessageCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import { supportWhatsappLink } from "@/lib/support-link";
import { formatMoney } from "@/lib/utils";
import type { AbandonedCheckout, Seller } from "@/lib/types";

export default function LeadsPage() {
  const api = useApi();
  const [leads, setLeads] = useState<AbandonedCheckout[]>([]);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [l, s] = await Promise.all([api.listLeads(), api.getSeller()]);
    if (l.ok) setLeads(l.data);
    else setError(l.error);
    if (s.ok) setSeller(s.data);
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">سلات متروكة</h1>
        <p className="mt-1 text-[13px] text-ink-mute">
          ناس كتبوا رقمهم وحطوا منتجات في السلة ومكملوش الطلب. ابعتلهم رسالة على واتساب. الطلب لما يتكمل بيتشال من هنا لوحده.
        </p>
      </div>
      {error ? <p className="surface p-6 text-[13px] text-ink-mute">{error}</p> : null}
      {!error && leads.length === 0 ? <p className="surface p-8 text-center text-[13px] text-ink-mute">مفيش سلات متروكة دلوقتي.</p> : null}
      <ul className="space-y-3">
        {leads.map((lead) => {
          const text = `أهلاً ${lead.name || ""}، لاحظنا إنك سبت ${lead.itemsCount} منتج في سلتك عند ${seller?.storeName ?? "متجرنا"}. لو محتاج مساعدة في إكمال الطلب أنا موجود.`;
          const link = supportWhatsappLink(lead.phone, text);
          return (
            <li key={lead.id} className="surface flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="text-[14px] font-bold text-ink">{lead.name || "بدون اسم"}</p>
                <p dir="ltr" className="text-right text-[12.5px] text-ink-mute">{lead.phone}</p>
                <p className="mt-1 text-[12.5px] text-ink-soft">
                  {lead.itemsCount} منتج، {formatMoney(lead.total, seller?.currency ?? "EGP")}
                </p>
              </div>
              <div className="flex gap-2">
                {link ? (
                  <a href={link} target="_blank" rel="noopener noreferrer">
                    <Button size="sm">
                      <MessageCircle className="h-4 w-4" />
                      رسالة واتساب
                    </Button>
                  </a>
                ) : null}
                <Button size="sm" variant="ghost" aria-label="إخفاء" onClick={() => api.dismissLead(lead.id).then(load)}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
