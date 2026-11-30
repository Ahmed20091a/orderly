"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Menu, X, ArrowLeft } from "lucide-react";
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
  { href: "/#how", label: "إزاي بيشتغل" },
  { href: "/#pricing", label: "الأسعار" },
  { href: "/#faq", label: "أسئلة" },
];

export function SiteNavbar() {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const hint = useRoleHint();
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    api.getSession().then(setSession);
  }, [api]);

  // Until the live session answers, the server hint decides, so the button never flashes.
  const role: "seller" | "customer" | "admin" | null =
    session === undefined ? hint : session ? (session.isAdmin ? "admin" : session.isCustomer ? "customer" : "seller") : null;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-sand-50">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" aria-label="Orderly">
          <Logo />
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-lg px-3 py-2 text-[13.5px] font-medium text-ink-soft transition hover:bg-white hover:text-ink"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          {IS_DEMO ? (
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200">
              معاينة
            </span>
          ) : null}
          <ThemeToggle />
          {role ? (
            <Link href={roleHref(role)}>
              <Button size="sm" variant="primary">
                {roleLabel(role)}
                <ArrowLeft className="h-4 w-4" />
              </Button>
            </Link>
          ) : (
            <>
              <Link href="/login">
                <Button size="sm" variant="ghost">
                  دخول
                </Button>
              </Link>
              <Link href="/join">
                <Button size="sm">ابدأ مجانًا</Button>
              </Link>
            </>
          )}
        </div>

        <ThemeToggle className="md:hidden" />
        <button
          type="button"
          className="rounded-lg p-2 text-ink-soft md:hidden"
          onClick={() => setOpen((value) => !value)}
          aria-label="القائمة"
          aria-expanded={open}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open ? (
        <div className="border-t border-slate-200/70 bg-sand-50 px-4 pb-4 pt-2 md:hidden">
          <nav className="flex flex-col">
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-2.5 text-sm font-medium text-ink-soft hover:bg-white"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="mt-3 flex gap-2">
            {role ? (
              <Link href={roleHref(role)} className="flex-1">
                <Button className="w-full">{roleLabel(role)}</Button>
              </Link>
            ) : (
              <>
                <Link href="/login" className="flex-1">
                  <Button variant="outline" className="w-full">
                    دخول
                  </Button>
                </Link>
                <Link href="/join" className="flex-1">
                  <Button className="w-full">ابدأ مجانًا</Button>
                </Link>
              </>
            )}
          </div>
        </div>
      ) : null}
    </header>
  );
}
