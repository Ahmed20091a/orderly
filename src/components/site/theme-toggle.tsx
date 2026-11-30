"use client";

import { useEffect, useState } from "react";
import { Moon, Sun, Zap, ZapOff } from "lucide-react";
import { MOTION_COOKIE, THEME_COOKIE, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

function ThemeButton({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>("light");

  useEffect(() => {
    setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
  }, []);

  function toggle() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.classList.toggle("dark", next === "dark");
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", next === "dark" ? "#0a1215" : "#fbf9f5"));
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    setTheme(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={theme === "dark"}
      aria-label={theme === "dark" ? "التبديل للوضع الفاتح" : "التبديل للوضع الداكن"}
      title={theme === "dark" ? "الوضع الفاتح" : "الوضع الداكن"}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-1.5 px-2.5 rounded-lg text-ink-soft ring-1 ring-slate-200 transition hover:bg-white hover:text-ink",
        className,
      )}
    >
      {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      <span className="text-xs font-semibold">{theme === "dark" ? "فاتح" : "داكن"}</span>
    </button>
  );
}

function MotionButton({ className }: { className?: string }) {
  const [reduced, setReduced] = useState(false);
  const [systemReduced, setSystemReduced] = useState(false);

  useEffect(() => {
    setReduced(document.documentElement.classList.contains("reduce-motion"));
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setSystemReduced(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  function toggle() {
    const next = !reduced;
    document.documentElement.classList.toggle("reduce-motion", next);
    document.cookie = `${MOTION_COOKIE}=${next ? "reduce" : "full"}; path=/; max-age=31536000; samesite=lax`;
    setReduced(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={systemReduced}
      aria-pressed={reduced || systemReduced}
      aria-label={systemReduced ? "الحركة مخفضة حسب إعداد جهازك" : reduced ? "تشغيل الحركات" : "تقليل الحركات"}
      title={systemReduced ? "الحركة مخفضة حسب إعداد جهازك" : reduced ? "تشغيل الحركات" : "تقليل الحركات"}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-1.5 px-2.5 rounded-lg text-ink-soft ring-1 ring-slate-200 transition hover:bg-white hover:text-ink",
        className,
      )}
    >
      {reduced || systemReduced ? <ZapOff className="h-4 w-4" /> : <Zap className="h-4 w-4" />}
      <span className="text-xs font-semibold">{systemReduced ? "حسب الجهاز" : reduced ? "تشغيل الحركة" : "تقليل الحركة"}</span>
    </button>
  );
}

export function ThemeToggle({ className }: { className?: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <MotionButton className={className} />
      <ThemeButton className={className} />
    </span>
  );
}
