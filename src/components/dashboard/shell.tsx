"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ClipboardList,
  LayoutDashboard,
  Link2,
  LogOut,
  Settings,
  ShieldCheck,
  Store,
  Menu,
  X,
  Tag,
  ShoppingCart,
  TrendingUp,
  CreditCard,
  ListChecks,
  Package,
} from "lucide-react";
import { Logo } from "@/components/site/navbar";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import { loginWithReturn } from "@/lib/safe-next";
import { APP_VERSION } from "@/lib/version";
import { supportWhatsappLink } from "@/lib/support-link";
import { IS_DEMO } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { Session } from "@/lib/types";

const nav = [
  { href: "/dashboard", label: "نظرة عامة", icon: LayoutDashboard },
  { href: "/dashboard/orders", label: "الطلبات", icon: ClipboardList },
  { href: "/dashboard/products", label: "المنتجات", icon: Package },
    { href: "/dashboard/store", label: "المتجر", icon: Store },
  { href: "/dashboard/offers", label: "الشحن والعروض", icon: Tag },
  { href: "/dashboard/setup", label: "إعداد المتجر", icon: ListChecks },
  { href: "/dashboard/connections", label: "واتساب والربط", icon: Link2 },
  { href: "/dashboard/gateways", label: "بوابات الدفع", icon: CreditCard },
  { href: "/dashboard/leads", label: "سلات متروكة", icon: ShoppingCart },
  { href: "/dashboard/profit", label: "الأرباح والتقارير", icon: TrendingUp },
  { href: "/dashboard/settings", label: "الإعدادات", icon: Settings },
];

function SuspendedSupportLink() {
  const api = useApi();
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api
      .getPlatformSettings()
      .then((s) => {
        if (active) setLink(supportWhatsappLink(s.supportWhatsapp, "أهلاً Orderly، حساب متجري موقوف وعايز أعرف السبب.") ?? "/contact");
      })
      .catch(() => {
        // settings could not be loaded: fall back to the contact page so the merchant always has a way to reach support
        if (active) setLink("/contact");
      });
    return () => {
      active = false;
    };
  }, [api]);
  if (!link) return null;
  return (
    <a href={link} {...(link.startsWith("/") ? {} : { target: "_blank", rel: "noopener noreferrer" })} className="mt-5 flex min-h-11 w-full items-center justify-center rounded-xl border border-slate-200 text-[13.5px] font-bold text-ink hover:bg-slate-50">
      {link.startsWith("/") ? "تواصل مع الدعم" : "كلّم الدعم على واتساب"}
    </a>
  );
}

export function DashboardShell({ children, initialSession }: { children: React.ReactNode; initialSession?: Session | null }) {
  const api = useApi();
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(initialSession ?? null);
  const [checked, setChecked] = useState(Boolean(initialSession));
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    // the server layout already answered; only the demo build and a missing answer ask again
    if (initialSession) {
      if (initialSession.isCustomer) router.replace("/account/orders");
      return;
    }
    let active = true;
    api.getSession().then((value) => {
      if (!active) return;
      setSession(value);
      setChecked(true);
      if (!value) router.replace(loginWithReturn(pathname));
      else if (value.isCustomer) router.replace("/account/orders");
    });
    return () => {
      active = false;
    };
  }, [api, router, initialSession, pathname]);

  async function signOut() {
    await api.signOut();
    router.replace("/login");
  }

  if (!checked) {
    return (
      <div className="grid min-h-screen place-items-center bg-sand-50">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    );
  }

  if (session?.suspended) {
    return (
      <div className="grid min-h-screen place-items-center bg-sand-50 px-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white p-6 text-center">
          <h1 className="text-lg font-extrabold text-ink">الحساب موقوف</h1>
          <p className="mt-2 text-[13.5px] leading-7 text-ink-soft">
            حساب متجرك موقوف من إدارة Orderly، فمفيش بيانات أو طلبات متاحة دلوقتي. كلّم فريق الدعم على واتساب وهنساعدك ترجّعه.
          </p>
          <SuspendedSupportLink />
          <Button className="mt-3 w-full" onClick={signOut}>
            تسجيل الخروج
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-sand-50">
      <div className="mx-auto flex w-full max-w-7xl">
        {/* Sidebar */}
        <aside className="sticky top-0 hidden print:hidden h-screen w-64 shrink-0 flex-col border-l border-slate-200/80 bg-white px-4 py-6 lg:flex">
          <Link href="/" aria-label="Orderly" className="inline-flex min-h-11 items-center">
            <Logo />
          </Link>

          <div className="mt-6 rounded-xl bg-sand-50 p-3">
            <p className="flex items-center gap-2 text-[11px] font-semibold text-ink-mute">
              <Store className="h-3.5 w-3.5" />
              المتجر
            </p>
            <p className="mt-1 truncate text-[13.5px] font-bold text-ink">
              {session?.storeName || "متجري"}
            </p>
            <p className="truncate text-[11.5px] text-ink-mute" dir="ltr">
              {session?.email}
            </p>
          </div>

          <nav className="mt-5 flex flex-1 flex-col gap-1">
            {nav.map((item) => {
              const active =
                item.href === "/dashboard"
                  ? pathname === "/dashboard"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  // Measured A/B on production at 1280x720 with the same merchant: these
                  // sidebar links prefetched 11-12 routes per page view, every one a full
                  // server render (41 requests total). With this off: 2-3 prefetches, 32
                  // requests. The remaining ones come from the logo, the store icon and
                  // the new-order button.
                  prefetch={false}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold transition",
                    active
                      ? "bg-brand-50 text-brand-800"
                      : "text-ink-soft hover:bg-slate-50 hover:text-ink",
                  )}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            {IS_DEMO ? (
              <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-[10.5px] leading-5 text-amber-700">
                البيانات محفوظة في المتصفح ده فقط حاليًا.
              </p>
            ) : null}
            {session?.isAdmin ? (
              <Link
                href="/admin"
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] font-semibold text-ink-soft hover:bg-slate-50"
              >
                <ShieldCheck className="h-4 w-4" />
                لوحة الإدارة
              </Link>
            ) : null}
            <button
              type="button"
              onClick={signOut}
              className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-[12.5px] font-semibold text-ink-soft transition hover:bg-rose-50 hover:text-rose-600"
            >
              <LogOut className="h-4 w-4" />
              تسجيل الخروج
            </button>
            <p className="px-3 pt-2 text-[11px] text-ink-mute/70" dir="ltr">
              {APP_VERSION}
            </p>
          </div>
        </aside>

        {/* Main */}
        <div className="min-w-0 flex-1">
          <header className="print:hidden sticky top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-slate-200/80 bg-sand-50 px-3 sm:gap-3 sm:px-6">
            <div className="flex items-center gap-2 lg:hidden">
              <button
                type="button"
                onClick={() => setMenuOpen((value) => !value)}
                aria-label="القائمة"
                className="rounded-lg p-2 text-ink-soft"
              >
                {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
              <Link href="/" aria-label="Orderly" className="inline-flex min-h-11 items-center">
                <Logo />
              </Link>
            </div>
            <div className="hidden lg:block">
              <p className="text-[12px] text-ink-mute">لوحة المتجر</p>
              <p className="text-[14px] font-bold text-ink">{session?.storeName || "متجري"}</p>
            </div>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <Link href="/dashboard/store" aria-label="رابط المتجر">
                <Button size="sm" variant="outline">
                  <Store className="h-4 w-4" />
                  <span className="hidden sm:inline">رابط المتجر</span>
                </Button>
              </Link>
            </div>
          </header>

          {menuOpen ? (
            <div className="border-b border-slate-200/80 bg-white px-4 py-3 lg:hidden">
              <nav className="flex flex-col gap-1">
                {nav.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold text-ink-soft hover:bg-slate-50"
                  >
                    <item.icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                ))}
                <button
                  type="button"
                  onClick={signOut}
                  className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <LogOut className="h-4 w-4" />
                  تسجيل الخروج
                </button>
              </nav>
            </div>
          ) : null}

          {session?.pending ? (
            <div
              role="status"
              data-testid="pending-review-banner"
              className="mx-4 mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13.5px] font-semibold leading-7 text-amber-800 sm:mx-6"
            >
              <strong className="font-extrabold">متجرك قيد المراجعة.</strong> جهّز متجرك براحتك: ضيف المنتجات وظبّط الإعدادات وأدخل بيانات بوابة الدفع. المتجر مش هيظهر للعملاء ومش هيستقبل طلبات، وبوابات الدفع مش هتتفعّل، لحد ما فريق Orderly يراجع حسابك ويفعّله.
            </div>
          ) : null}

          <main className="px-4 py-6 sm:px-6 lg:py-8">{children}</main>
        </div>
      </div>
    </div>
  );
}
