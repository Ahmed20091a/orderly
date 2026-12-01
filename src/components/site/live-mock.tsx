"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, Check, MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { CountUp } from "@/components/ui/count-up";

const stages = ["جديد", "مؤكد", "قيد التحضير", "تم الشحن", "تم التسليم"];
const tones = [
  "bg-sky-50 text-sky-700 ring-sky-200",
  "bg-indigo-50 text-indigo-700 ring-indigo-200",
  "bg-amber-50 text-amber-700 ring-amber-200",
  "bg-violet-50 text-violet-700 ring-violet-200",
  "bg-brand-50 text-brand-700 ring-brand-200",
];
const rows = [
  { name: "منى عبد الرحمن", total: "770", start: 0 },
  { name: "أحمد فتحي", total: "1,200", start: 1 },
  { name: "سارة محمود", total: "580", start: 2 },
  { name: "يوسف الشريف", total: "950", start: 3 },
];

/** Product mock: statuses advance on a loop. Static when reduced motion is on. */
export function LiveDashboardMock() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    
    const id = setInterval(() => setTick((t) => t + 1), 2600);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="relative">
      <div className="surface relative overflow-hidden p-4 shadow-lift animate-float-slow">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-ink-mute">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-300" />
            <span className="h-2.5 w-2.5 rounded-full bg-brand-300" />
            <span className="mr-2">لوحة المتجر</span>
          </div>
          <span className="flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 text-[10px] text-ink-mute">
            <span className="h-1.5 w-1.5 rounded-full bg-brand-500 animate-pulse-dot" aria-hidden />
            مثال توضيحي
          </span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[
            { label: "طلبات اليوم", value: 12 },
            { label: "قيد التحضير", value: 4 },
            { label: "تم التسليم", value: 26 },
          ].map((s) => (
            <div key={s.label} className="rounded-xl bg-sand-50 p-3">
              <p className="text-[10px] text-ink-mute">{s.label}</p>
              <p className="mt-1 text-lg font-extrabold text-ink">
                <CountUp value={s.value} format={(n) => n.toLocaleString("en-US")} />
              </p>
            </div>
          ))}
        </div>
        <ul className="mt-3 space-y-2" aria-label="مثال لطلبات متغيرة الحالة">
          {rows.map((row) => {
            const i = (row.start + tick) % stages.length;
            return (
              <li key={row.name} className="flex items-center justify-between rounded-xl border border-slate-100 bg-white px-3 py-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-50 text-[11px] font-bold text-brand-700">
                    {row.name.slice(0, 1)}
                  </span>
                  <div>
                    <p className="text-[12px] font-semibold text-ink">{row.name}</p>
                    <p className="text-[10px] text-ink-mute">{row.total} ج.م</p>
                  </div>
                </div>
                <span
                  key={`${row.name}-${i}`}
                  className={cn("animate-pop rounded-full px-2 py-1 text-[10px] font-semibold ring-1 ring-inset", tones[i])}
                >
                  {stages[i]}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="mt-3 flex items-center justify-between rounded-xl bg-ink px-3 py-2.5 text-white">
          <span className="flex items-center gap-2 text-[11.5px] font-medium">
            <MessageCircle className="h-3.5 w-3.5 text-brand-300" />
            رابط تتبع العميل جاهز
          </span>
          <span className="rounded-md bg-white/10 px-2 py-1 text-[10px]">orderly/track/3f9c…</span>
        </div>
      </div>

      {/* Floating customer-view card */}
      <div className="absolute -bottom-24 -left-2 hidden w-48 animate-float-slower rounded-2xl border border-slate-200/80 bg-white p-3 shadow-lift sm:block lg:-left-8" aria-hidden>
        <p className="text-[10px] font-semibold text-ink-mute">صفحة العميل</p>
        <div className="mt-2 space-y-1.5">
          {["تم استلام الطلب", "جاري التجهيز", "في الطريق"].map((s, idx) => (
            <div key={s} className="flex items-center gap-2 text-[11px] font-semibold text-ink">
              <span className={cn("grid h-4 w-4 place-items-center rounded-full", idx < 2 ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-400")}>
                {idx < 2 ? <Check className="h-2.5 w-2.5" /> : <BadgeCheck className="h-2.5 w-2.5" />}
              </span>
              {s}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
