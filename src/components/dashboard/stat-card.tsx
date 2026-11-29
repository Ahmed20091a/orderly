import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "bg-brand-50 text-brand-700",
}: {
  label: string;
  value: string;
  hint?: string;
  icon: LucideIcon;
  tone?: string;
}) {
  return (
    <div className="surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-medium text-ink-mute">{label}</p>
          <p className="mt-1.5 break-words text-[19px] font-extrabold leading-tight text-ink sm:text-[21px]">
            {value}
          </p>
          {hint ? <p className="mt-1 text-[11px] text-ink-mute">{hint}</p> : null}
        </div>
        <span className={cn("grid h-9 w-9 place-items-center rounded-xl", tone)}>
          <Icon className="h-4.5 w-4.5" />
        </span>
      </div>
    </div>
  );
}
