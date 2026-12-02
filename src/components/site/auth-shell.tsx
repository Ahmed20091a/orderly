import { IS_DEMO } from "@/lib/config";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { BotDebug } from "./bot-debug";
import { MascotSwitch } from "./mascot-switch";
import { Logo } from "./navbar";
import { SupportWhatsapp } from "./support-whatsapp";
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
  mode = "login",
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  points?: string[];
  audience?: "seller" | "customer";
  mode?: "login" | "register";
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <BotDebug />
      <main id="main" className="flex flex-col px-5 py-6 sm:px-10 lg:px-16">
        <div className="flex items-center justify-between">
          <Link href="/" aria-label="Orderly" className="inline-flex min-h-11 items-center">
            <Logo />
          </Link>
          <ThemeToggle />
        </div>

        <div className="auth-form mx-auto flex w-full max-w-sm flex-1 flex-col justify-center pt-10 pb-24 lg:pb-10">
          {audience ? (
            <div className="mb-6">
              <p className="mb-2 text-[12.5px] font-semibold text-ink-soft">
                {mode === "register" ? "هتسجّل كـ:" : "بتدخل كـ:"}
              </p>
              <div role="tablist" aria-label="نوع الحساب" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                {(
                  [
                    { key: "seller", label: "تاجر", hint: "عندي متجر وبدير طلباتي", href: mode === "register" ? "/register" : "/login" },
                    { key: "customer", label: "عميل", hint: "بشتري وبتابع طلباتي", href: mode === "register" ? "/account/register" : "/account/login" },
                  ] as const
                ).map((tab) => (
                  <Link
                    key={tab.key}
                    href={tab.href}
                    role="tab"
                    aria-selected={audience === tab.key}
                    className={cn(
                      "rounded-lg px-2 py-2 text-center transition",
                      audience === tab.key ? "bg-white text-ink shadow-sm tab-selected" : "text-ink-mute hover:text-ink",
                    )}
                  >
                    <span className="block text-[13.5px] font-bold">{tab.label}</span>
                    <span className="block text-[11px] font-medium leading-4">{tab.hint}</span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
          <h1 className="text-2xl font-extrabold text-ink">{title}</h1>
          <p className="mt-2 text-[13.5px] leading-6 text-ink-mute">{subtitle}</p>
          <div className="mt-7">{children}</div>
          {footer ? <div className="mt-6 text-[13px] text-ink-mute">{footer}</div> : null}
        </div>

        <div className="hidden justify-center pb-5 min-[480px]:flex"><SupportWhatsapp inline /></div>
        <p className="text-center text-[11.5px] text-ink-mute">Orderly، إدارة طلبات المتاجر من مكان واحد</p>
      </main>

      <aside className="relative hidden flex-col overflow-hidden bg-[#0e1311] px-14 py-8 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:justify-center">
        <div className="auth-grid pointer-events-none absolute inset-0" aria-hidden />
        <span className="auth-orb auth-orb-a pointer-events-none absolute -top-24 -start-20 h-96 w-96 rounded-full" aria-hidden />
        <span className="auth-orb auth-orb-b pointer-events-none absolute -bottom-32 -end-24 h-[26rem] w-[26rem] rounded-full" aria-hidden />
        <span className="auth-shape auth-shape-a pointer-events-none absolute start-[12%] top-[22%] h-6 w-6 rounded-md border border-brand-400/40" aria-hidden />
        <span className="auth-shape auth-shape-b pointer-events-none absolute end-[14%] top-[34%] h-4 w-4 rounded-full border border-brand-300/40" aria-hidden />
        <span className="auth-shape auth-shape-c pointer-events-none absolute start-[20%] top-[58%] h-5 w-5 rotate-45 border border-brand-400/30" aria-hidden />
        <p className="auth-rise absolute inset-x-14 top-8 z-10 text-[12.5px] text-white/60">نظام لإدارة طلبات متجرك من أول رسالة لحد التسليم</p>
        <div className="relative z-0 h-[42vh] min-h-[250px] w-full">
          <MascotSwitch />
        </div>
        <div className="relative z-10 mt-6 text-center">
          <h2 className="auth-rise-2 mx-auto max-w-lg text-[22px] font-bold leading-[1.7] text-white">
            الطلب اللي ما اتسجلش ما بيتشحنش. هنا كل طلب له مكان وحالة وصاحب.
          </h2>
          <ul className="auth-rise-3 mx-auto mt-5 flex w-fit flex-col space-y-2.5 text-start">
            {(points ?? defaultPoints).map((point) => (
              <li key={point} className="flex items-start gap-3 text-[13px] leading-6 text-white/70">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" />
                {point}
              </li>
            ))}
          </ul>
          {IS_DEMO ? <p className="mt-4 text-[12px] text-white/60">الحسابات والبيانات محفوظة في المتصفح ده فقط حاليًا.</p> : null}
        </div>
      </aside>
    </div>
  );
}
