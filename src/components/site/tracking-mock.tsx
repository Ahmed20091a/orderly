"use client";

import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const steps = ["تم استلام الطلب", "تم تأكيد الطلب", "جاري التجهيز", "في الطريق للتوصيل", "تم التسليم"];

/** Example of the customer tracking page. Steps advance on a loop; static (all shown) under reduced motion. */
export function TrackingMock() {
  const [active, setActive] = useState(2);
  useEffect(() => {
    
    const id = setInterval(() => setActive((a) => (a + 1) % (steps.length + 1)), 1900);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="mx-auto w-full max-w-sm rounded-3xl border border-white/10 bg-white p-5 shadow-lift">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-extrabold text-ink">طلبك رقم 1042</p>
        <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[10.5px] font-bold text-brand-700">مثال توضيحي</span>
      </div>
      <ol className="mt-5 space-y-0">
        {steps.map((s, i) => {
          const done = i < active;
          const current = i === active;
          return (
            <li key={s} className="relative flex gap-3 pb-5 last:pb-0">
              {i < steps.length - 1 ? (
                <span className={cn("absolute right-[11px] top-6 h-full w-0.5 transition-colors duration-500", done ? "bg-brand-500" : "bg-slate-200")} aria-hidden />
              ) : null}
              <span
                className={cn(
                  "relative z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition-all duration-500",
                  done ? "border-brand-600 bg-brand-600 text-white" : current ? "border-brand-500 bg-white ring-4 ring-brand-100" : "border-slate-200 bg-white",
                )}
              >
                {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : current ? <span className="h-2 w-2 rounded-full bg-brand-500 animate-pulse-dot" /> : null}
              </span>
              <span className={cn("pt-0.5 text-[13px] font-semibold transition-colors duration-500", done || current ? "text-ink" : "text-ink-mute")}>{s}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
