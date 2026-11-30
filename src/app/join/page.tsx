import Link from "next/link";
import { ArrowLeft, ShoppingBag, Store } from "lucide-react";
import { AuthShell } from "@/components/site/auth-shell";

const JOIN_TITLE = "إنشاء حساب | Orderly";
const JOIN_TEXT = "اختار نوع حسابك في Orderly: تاجر يدير طلباته، أو عميل يتابع طلباته.";

export const metadata = {
  title: "إنشاء حساب",
  description: JOIN_TEXT,
  alternates: { canonical: "/join" },
  openGraph: { title: JOIN_TITLE, description: JOIN_TEXT, type: "website", locale: "ar_EG", siteName: "Orderly", url: "/join", images: [{ url: "/og.png", width: 1200, height: 630, alt: "Orderly" }] },
  twitter: { card: "summary_large_image", title: JOIN_TITLE, description: JOIN_TEXT, images: ["/og.png"] },
};

const cards = [
  {
    href: "/register",
    icon: Store,
    title: "أنا تاجر",
    text: "سجّل طلباتك، تابع حالتها، وابعت للعميل رابط يتابع منه.",
  },
  {
    href: "/account/register",
    icon: ShoppingBag,
    title: "أنا عميل",
    text: "تابع طلباتك من متاجر مختلفة في مكان واحد.",
  },
];

export default function JoinPage() {
  return (
    <AuthShell title="ابدأ مع Orderly" subtitle="اختار نوع الحساب اللي يناسبك.">
      <div className="grid gap-3">
        {cards.map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="group flex items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 transition duration-200 hover:-translate-y-0.5 hover:border-brand-500 hover:shadow-lift focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/20 active:scale-[.99]"
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">
              <card.icon className="h-5 w-5" />
            </span>
            <span className="flex-1">
              <span className="block text-[15px] font-extrabold text-ink">{card.title}</span>
              <span className="mt-1 block text-[12.5px] leading-6 text-ink-mute">{card.text}</span>
            </span>
            <ArrowLeft className="mt-1 h-4 w-4 text-ink-mute transition group-hover:-translate-x-1 group-hover:text-brand-700" />
          </Link>
        ))}
      </div>
      <p className="mt-6 text-[13px] text-ink-mute">
        عندك حساب؟{" "}
        <Link href="/login" className="font-semibold text-brand-700 hover:underline">
          سجّل دخول
        </Link>
      </p>
    </AuthShell>
  );
}
