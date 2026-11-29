import { IS_DEMO } from "@/lib/config";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { Logo } from "./navbar";
import { ThemeToggle } from "./theme-toggle";
import { cn } from "@/lib/utils";

const defaultPoints = [
  "كل طلباتك في جدول واحد بدل الرسايل المتفرقة",
  "حالة الطلب والدفع والتوصيل واضحة في أي وقت",
  "رابط متابعة للعميل من غير حساب",
];

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
  points,
  audience,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  points?: string[];
  audience?: "seller" | "customer";
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col px-5 py-6 sm:px-10 lg:px-16">
        <div className="flex items-center justify-between">
          <Link href="/" aria-label="Orderly">
            <Logo />
          </Link>
          <ThemeToggle />
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          {audience ? (
            <div role="tablist" aria-label="نوع الحساب" className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-[13px] font-bold">
              {(
                [
                  { key: "seller", label: "تاجر", href: "/login" },
                  { key: "customer", label: "عميل", href: "/account/login" },
                ] as const
              ).map((tab) => (
                <Link
                  key={tab.key}
                  href={tab.href}
                  role="tab"
                  aria-selected={audience === tab.key}
                  className={cn(
                    "rounded-lg py-2 text-center transition",
                    audience === tab.key ? "bg-white text-ink shadow-sm" : "text-ink-mute hover:text-ink",
                  )}
                >
                  {tab.label}
                </Link>
              ))}
            </div>
          ) : null}
          <h1 className="text-2xl font-extrabold text-ink">{title}</h1>
          <p className="mt-2 text-[13.5px] leading-6 text-ink-mute">{subtitle}</p>
          <div className="mt-7">{children}</div>
          {footer ? <div className="mt-6 text-[13px] text-ink-mute">{footer}</div> : null}
        </div>

        <p className="text-center text-[11.5px] text-ink-mute">Orderly، إدارة طلبات المتاجر من مكان واحد</p>
      </div>

      <aside className="relative hidden flex-col justify-between overflow-hidden bg-[#121614] px-14 py-8 text-white lg:flex" aria-hidden="false">
        <p className="text-[12.5px] text-white/50">نظام لإدارة طلبات متجرك من أول رسالة لحد التسليم</p>
        <div>
          <span className="text-5xl font-extrabold leading-none text-brand-500/50" aria-hidden>
            &ldquo;
          </span>
          <h2 className="mt-3 max-w-lg text-[27px] font-bold leading-[1.75] text-white">
            الطلب اللي ما اتسجلش ما بيتشحنش. هنا كل طلب له مكان وحالة وصاحب.
          </h2>
          <ul className="mt-8 space-y-3.5">
            {(points ?? defaultPoints).map((point) => (
              <li key={point} className="flex items-start gap-3 text-[13.5px] leading-6 text-white/70">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" />
                {point}
              </li>
            ))}
          </ul>
        </div>
        {IS_DEMO ? <p className="text-[12px] text-white/40">الحسابات والبيانات محفوظة في المتصفح ده فقط حاليًا.</p> : <span />}
      </aside>
    </div>
  );
}
