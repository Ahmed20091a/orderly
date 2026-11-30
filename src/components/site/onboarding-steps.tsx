import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const ACCOUNT = ["التسجيل", "التأكيد"] as const;
const SETUP = ["المتجر", "المصدر", "الربط", "الشحن"] as const;

/** Two separate progress bars: account (sign-up, confirm) on the auth pages, setup inside the merchant area. */
export function OnboardingSteps({ kind, current, className }: { kind: "account" | "setup"; current: 1 | 2 | 3 | 4; className?: string }) {
  const STEPS: readonly string[] = kind === "account" ? ACCOUNT : SETUP;
  return (
    <ol className={cn("flex w-full items-start", className)} aria-label={kind === "account" ? "خطوات إنشاء الحساب" : "خطوات إعداد المتجر"}>
      {STEPS.map((label, i) => {
        const n = i + 1;
        const state = n < current ? "done" : n === current ? "now" : "next";
        return (
          <li key={label} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center" aria-current={state === "now" ? "step" : undefined}>
            <div className="flex w-full items-center">
              <span className={cn("h-0.5 flex-1 rounded-full", i === 0 ? "bg-transparent" : n <= current ? "bg-brand-600" : "bg-slate-200")} aria-hidden="true" />
              <span
                className={cn(
                  "grid h-7 w-7 shrink-0 sm:h-8 sm:w-8 place-items-center rounded-full text-[13px] font-bold transition",
                  state === "done" && "bg-brand-600 text-white",
                  state === "now" && "bg-white text-brand-700 ring-2 ring-brand-600",
                  state === "next" && "bg-slate-100 text-ink-mute ring-1 ring-slate-200",
                )}
              >
                {state === "done" ? <Check className="h-4 w-4" aria-hidden="true" /> : n}
              </span>
              <span className={cn("h-0.5 flex-1 rounded-full", i === STEPS.length - 1 ? "bg-transparent" : n < current ? "bg-brand-600" : "bg-slate-200")} aria-hidden="true" />
            </div>
            <span className={cn("max-w-full truncate px-1 text-[12px] leading-4", state === "now" ? "font-bold text-ink" : "text-ink-mute")}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}
