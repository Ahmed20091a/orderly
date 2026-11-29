import * as React from "react";
import { cn } from "@/lib/utils";

export function Badge({
  className,
  tone = "bg-slate-100 text-slate-600 ring-slate-200",
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset",
        tone,
        className,
      )}
      {...props}
    />
  );
}
