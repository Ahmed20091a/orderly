import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const STEPS = ["التسجيل", "تأكيد الحساب", "ربط المتجر"] as const;

/** Progress for a new merchant: sign-up, account confirmation, then connecting the store. `current` is 1 to 3. */
export function OnboardingSteps({ current, className }: { current: 1 | 2 | 3; className?: string }) {
  return (
    <ol className={cn("flex w-full items-start", className)} aria-label="خطوات إنشاء الحساب">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const state = n < current ? "done" : n === current ? "now" : "next";
        return (
          <li key={label} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center" aria-current={state === "now" ? "step" : undefined}>
            <div className="flex w-full items-center">
              <span className={cn("h-0.5 flex-1 rounded-full", i === 0 ? "bg-transparent" : n <= current ? "bg-brand-600" : "bg-slate-200")} aria-hidden="true" />
              <span
                className={cn(
                  "grid h-8 w-8 shrink-0 place-items-center rounded-full text-[13px] font-bold transition",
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
