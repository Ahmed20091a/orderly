import Link from "next/link";
import { SiteFooter } from "./footer";
import { Logo } from "./navbar";

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-sand-50">
      <header className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4">
          <Link href="/" aria-label="Orderly" className="inline-flex min-h-11 items-center">
            <Logo />
          </Link>
          <Link href="/" className="text-[13px] text-ink-mute hover:text-ink">
            الرئيسية
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-[24px] font-extrabold text-ink">{title}</h1>
        <p className="mt-1 text-[12px] text-ink-mute">آخر تحديث: {updated}</p>
        <div className="mt-6 space-y-6 text-[14px] leading-8 text-ink-soft">{children}</div>
      </main>
      <SiteFooter />
    </div>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-[16px] font-bold text-ink">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}
