"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  ShieldCheck,
  Store,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import { IS_DEMO } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { Session } from "@/lib/types";

const nav = [
  { href: "/admin", label: "نظرة عامة", icon: LayoutDashboard },
  { href: "/admin/sellers", label: "البائعون", icon: Store },
  { href: "/admin/replacements", label: "طلبات بديلة", icon: RefreshCw },
  { href: "/admin/help", label: "تذاكر الدعم", icon: LifeBuoy },
  { href: "/admin/settings", label: "إعدادات المنصة", icon: Settings },
  { href: "/admin/audit", label: "سجل العمليات", icon: Activity },
];

export function AdminShell({ children, initialSession }: { children: React.ReactNode; initialSession?: Session | null }) {
  const api = useApi();
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(initialSession ?? null);
  const [checked, setChecked] = useState(Boolean(initialSession));
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    // the server layout already checked admin access and the session
    if (initialSession) return;
    let active = true;
    api.getSession().then(async (value) => {
      if (!active) return;
      const access = await api.isAdmin();
      const isAdmin = typeof access === "boolean" ? access : access.admin;
      const admin = isAdmin ? value : null;
      if (!admin) {
        router.replace("/admin/login");
        return;
      }
      setSession(admin);
      setChecked(true);
    });
    return () => {
      active = false;
    };
  }, [api, router, initialSession]);

  async function signOut() {
    await api.signOut();
    router.replace("/admin/login");
  }

  if (!checked) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-brand-400" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-sand-50">
      <div className="flex w-full">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-ink px-4 py-6 lg:flex">
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-brand-300">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[14px] font-extrabold text-white">Orderly Admin</p>
              <p className="text-[10.5px] text-white/60">لوحة إدارة المنصة</p>
            </div>
          </div>

          <nav className="mt-7 flex flex-1 flex-col gap-1">
            {nav.map((item) => {
              const active =
                item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-semibold transition",
                    active
                      ? "bg-white/10 text-white"
                      : "text-white/60 hover:bg-white/5 hover:text-white",
                  )}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="space-y-2 border-t border-white/10 pt-4">
            {IS_DEMO ? (
              <p className="rounded-lg bg-amber-400/10 px-2.5 py-2 text-[10.5px] leading-5 text-amber-200">
                البيانات محفوظة في المتصفح ده فقط حاليًا.
              </p>
            ) : null}
            <p className="truncate px-1 text-[11px] text-white/60" dir="ltr">
              {session?.email}
            </p>
            <button
              type="button"
              onClick={signOut}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] font-semibold text-white/60 transition hover:bg-white/5 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
              خروج
            </button>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-sand-50 px-4 sm:px-6">
            <div className="flex items-center gap-2 lg:hidden">
              <button
                type="button"
                onClick={() => setMenuOpen((value) => !value)}
                aria-label="القائمة"
                className="rounded-lg p-2 text-ink-soft"
              >
                {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
              <span className="text-[14px] font-extrabold text-ink">Orderly Admin</span>
            </div>
            <div className="hidden lg:block">
              <p className="text-[12px] text-ink-mute">لوحة إدارة المنصة</p>
              <p className="text-[13.5px] font-bold text-ink">إدارة Orderly</p>
            </div>
            <Link href="/">
              <Button size="sm" variant="outline">
                الموقع الرئيسي
              </Button>
            </Link>
          </header>

          {menuOpen ? (
            <div className="border-b border-slate-200/80 bg-white px-4 py-3 lg:hidden">
              <nav className="flex flex-col gap-1">
                {nav.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-semibold text-ink-soft hover:bg-slate-50"
                  >
                    <item.icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                ))}
                <button
                  type="button"
                  onClick={signOut}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <LogOut className="h-4 w-4" />
                  خروج
                </button>
              </nav>
            </div>
          ) : null}

          <main className="mx-auto w-full max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
        </div>
      </div>
    </div>
  );
}
