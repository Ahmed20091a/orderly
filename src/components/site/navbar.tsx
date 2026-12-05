"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Menu, X, ArrowLeft, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IS_DEMO } from "@/lib/config";
import { cn } from "@/lib/utils";
import { useApi } from "@/lib/api";
import { ThemeToggle } from "./theme-toggle";
import { roleHref, roleLabel, useRoleHint } from "./role-hint-context";
import type { Session } from "@/lib/types";

export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 132 40" role="img" aria-label="Orderly" direction="ltr" className={cn("h-9 w-auto shrink-0", className)}>
      <text x="2" y="25" textAnchor="start" direction="ltr" fontSize="27" fontWeight="800" letterSpacing="-0.5" fill="currentColor" className="text-ink" fontFamily="system-ui, -apple-system, 'Segoe UI', Arial, sans-serif">
        orderly
      </text>
      <path d="M6 33.5h92c14 0 22-4 25-12" stroke="#13bd85" strokeWidth="4" strokeLinecap="round" fill="none" />
    </svg>
  );
}

const links = [
  { href: "/#features", label: "المميزات" },
  { href: "/how-it-works", label: "إزاي بيشتغل" },
  { href: "/#pricing", label: "الأسعار" },
  { href: "/#faq", label: "أسئلة" },
];

/** In-page anchors stay plain links (the browser scrolls them); real routes get client navigation. */
function NavLink({ href, className, onClick, children }: { href: string; className: string; onClick?: () => void; children: React.ReactNode }) {
  if (href.startsWith("/#")) {
    return (
      <a href={href} className={className} onClick={onClick}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={className} onClick={onClick}>
      {children}
    </Link>
  );
}

export function SiteNavbar() {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const hint = useRoleHint();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  const [scrolled, setScrolled] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    api.getSession().then(setSession);
  }, [api]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  // Until the live session answers, the server hint decides, so the button never flashes.
  const role: "seller" | "customer" | "admin" | null =
    session === undefined ? hint : session ? (session.isAdmin ? "admin" : session.isCustomer ? "customer" : "seller") : null;

  async function signOut() {
    setLeaving(true);
    try {
      await api.signOut();
    } finally {
      setSession(null);
      setLeaving(false);
      router.replace("/");
      router.refresh();
    }
  }

  return (
    <header ref={headerRef} className={cn("nav-enter sticky top-0 z-40 border-b border-slate-200/70 bg-sand-50", scrolled && "nav-scrolled")}>
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" aria-label="Orderly" className="inline-flex min-h-11 items-center">
          <Logo />
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          {links.map((link) => (
            <NavLink
              key={link.href}
              href={link.href}
              className="nav-link inline-flex min-h-11 items-center whitespace-nowrap rounded-lg px-2.5 py-2 text-[13.5px] font-medium text-ink-soft transition hover:bg-white hover:text-ink lg:px-3"
            >
              {link.label}
            </NavLink>
          ))}
        </nav>

        <div className="mr-auto flex items-center gap-2 md:mr-0">
          {IS_DEMO ? (
            <span className="hidden rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200">
              معاينة
            </span>
          ) : null}
          <ThemeToggle className="hidden md:inline-flex" />
          {role ? (
            <>
              <Link href={roleHref(role)}>
                <Button size="sm" variant="primary">
                  {roleLabel(role)}
                  <ArrowLeft className="h-4 w-4" />
                </Button>
              </Link>
              <Button size="sm" variant="ghost" className="rounded-lg w-9 px-0 text-ink-soft ring-1 ring-slate-200 hover:bg-white lg:w-auto lg:px-3.5" onClick={signOut} disabled={leaving} aria-label="تسجيل خروج">
                <LogOut className="h-4 w-4" />
                <span className="hidden lg:inline">تسجيل خروج</span>
              </Button>
            </>
          ) : (
            <>
              <Link href="/login" className="hidden sm:inline-flex">
                <Button size="sm" variant="ghost">
                  تسجيل الدخول
                </Button>
              </Link>
              <Link href="/join" className="max-w-[46vw] sm:max-w-none">
                <Button size="sm" className="w-full truncate">إنشاء حساب مجاني</Button>
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="grid h-11 w-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-lg text-ink-soft ring-1 ring-slate-200 transition hover:bg-white hover:text-ink md:hidden"
          onClick={() => setOpen((value) => !value)}
          aria-label="القائمة"
          aria-expanded={open}
        >
          {open ? <X key="x" className="icon-swap h-5 w-5" /> : <Menu key="m" className="icon-swap h-5 w-5" />}
        </button>
      </div>

      {open ? (
        <div className="menu-enter border-t border-slate-200/70 bg-sand-50 px-4 pb-4 pt-2 md:hidden">
          <nav className="flex flex-col">
            {links.map((link) => (
              <NavLink
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2.5 text-sm font-medium text-ink-soft hover:bg-white"
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
          {!role ? (
            <div className="mt-3 flex flex-col gap-1">
              <Link href="/login" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-sm font-medium text-ink-soft hover:bg-white">
                تسجيل الدخول
              </Link>
              <Link href="/join" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2.5 text-sm font-bold text-brand-700 hover:bg-white">
                إنشاء حساب مجاني
              </Link>
            </div>
          ) : null}
          <div className="mt-3 flex items-center justify-between rounded-lg px-3 py-1.5 text-sm font-medium text-ink-soft">
            <span>المظهر</span>
            <ThemeToggle />
          </div>
        </div>
      ) : null}
    </header>
  );
}
