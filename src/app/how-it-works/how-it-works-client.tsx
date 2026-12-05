"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  BadgeCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  ExternalLink,
  FileText,
  History,
  Link2,
  LogIn,
  MessageCircle,
  Package,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Store,
  Tag,
  TrendingUp,
  Truck,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { SiteFooter } from "@/components/site/footer";
import { SiteNavbar } from "@/components/site/navbar";
import { Reveal } from "@/components/site/reveal";
import { TrackingMock } from "@/components/site/tracking-mock";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import { DEFAULT_SETTINGS } from "@/lib/config";
import {
  DELIVERY_STATUS_LABEL,
  ORDER_STATUS_LABEL,
  PAYMENT_STATUS_LABEL,
  formatNumber,
} from "@/lib/utils";
import type { DeliveryStatus, OrderStatus, PaymentStatus } from "@/lib/types";

const TOC = [
  { href: "#account", label: "الحساب" },
  { href: "#store", label: "المتجر والمنتجات" },
  { href: "#orders", label: "الطلبات" },
  { href: "#statuses", label: "الحالات" },
  { href: "#tracking", label: "رابط التتبع" },
  { href: "#payments", label: "الفلوس والتوصيل" },
  { href: "#dashboard", label: "اللوحة والتقارير" },
  { href: "#plan", label: "الخطة المجانية" },
  { href: "#scope", label: "حدود النظام" },
];

const ORDER_STATUSES: OrderStatus[] = ["new", "confirmed", "preparing", "shipped", "delivered", "cancelled", "returned"];
const PAYMENT_STATUSES: PaymentStatus[] = ["unpaid", "partial", "paid", "refunded"];
const DELIVERY_STATUSES: DeliveryStatus[] = ["pending", "out_for_delivery", "delivered", "failed"];

const faqs = [
  {
    q: "محتاج دومين أو استضافة؟",
    a: "لأ. متجرك بيشتغل على رابط جاهز جوه Orderly، ومش محتاج تشتري دومين ولا تستضيف حاجة عندك.",
  },
  {
    q: "العميل محتاج ينزّل تطبيق أو يعمل حساب؟",
    a: "لأ. بيفتح رابط المتجر أو رابط تتبع طلبه من المتصفح على الموبايل أو الكمبيوتر. الحساب اختياري لو حب يشوف كل طلباته في مكان واحد.",
  },
  {
    q: "مين بيشوف بيانات عملائي؟",
    a: "إنت بس. كل تاجر معزول عن التاني ومش بيشوف غير طلباته هو. رابط التتبع بيعرض حالة الطلب والأصناف والإجمالي، من غير رقم العميل أو عنوانه.",
  },
  {
    q: "أقدر أنقل طلباتي من متجر تاني؟",
    a: "فيه سحب طلبات من Shopify من صفحة الربط، ولسه تجريبي، فاتأكد بطلب تجريبي قبل ما تعتمد عليه. وتقدر كمان تحمّل نسخة من طلباتك من صفحة الطلبات.",
  },
];

function Step({
  id,
  n,
  icon: Icon,
  title,
  lead,
  children,
}: {
  id: string;
  n: string;
  icon: LucideIcon;
  title: string;
  lead: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <div className="flex items-start gap-3.5">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-[11.5px] font-bold tracking-wide text-brand-700">{n}</p>
          <h2 className="text-[21px] font-extrabold leading-snug text-ink sm:text-[25px]">{title}</h2>
        </div>
      </div>
      <p className="mt-4 text-[14.5px] leading-8 text-ink-soft">{lead}</p>
      {children}
    </section>
  );
}

function Point({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: ReactNode }) {
  return (
    <div className="surface p-4">
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-50 text-brand-700">
        <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
      </span>
      <h3 className="mt-3 text-[14px] font-bold text-ink">{title}</h3>
      <p className="mt-1.5 text-[12.5px] leading-6 text-ink-mute">{body}</p>
    </div>
  );
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="mt-4 space-y-2.5 text-[13.5px] leading-7 text-ink-soft">
      {items.map((item) => (
        <li key={item} className="flex gap-2.5">
          <Check className="mt-1.5 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function Path({ children }: { children: string }) {
  return (
    <code dir="ltr" className="mx-1 inline-block rounded-md bg-slate-100 px-1.5 py-0.5 text-[12.5px] font-semibold text-ink">
      {children}
    </code>
  );
}

export default function HowItWorksClient() {
  const api = useApi();
  const [limit, setLimit] = useState(DEFAULT_SETTINGS.freePlanMonthlyOrders);

  useEffect(() => {
    let active = true;
    api
      .getPlatformSettings()
      .then((settings) => {
        if (active && Number.isFinite(settings?.freePlanMonthlyOrders)) setLimit(settings.freePlanMonthlyOrders);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [api]);

  return (
    <div className="min-h-screen bg-sand-50">
      <SiteNavbar />

      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-ink focus:shadow-lg"
      >
        تخطي للمحتوى
      </a>

      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-slate-200/70 bg-white">
          <div className="pointer-events-none absolute inset-0 grid-lines opacity-50" aria-hidden />
          <div className="relative mx-auto w-full max-w-3xl px-4 py-14 sm:px-6 lg:py-20">
            <div className="stagger">
              <Badge tone="bg-white text-brand-700 ring-brand-200">
                <ClipboardList className="h-3.5 w-3.5" />
                دليل النظام
              </Badge>
              <h1 className="mt-5 text-balance text-[30px] font-extrabold leading-[1.3] text-ink sm:text-[42px] sm:leading-[1.22]">
                إزاي Orderly بيشتغل{" "}
                <span className="relative mx-1 inline-block">
                  <span className="relative z-10 text-brand-700">من أول رسالة لآخر تسليم</span>
                  <span className="absolute inset-x-0 bottom-1 z-0 h-3 rounded hero-mark" aria-hidden />
                </span>
              </h1>
              <p className="mt-5 max-w-2xl text-[15px] leading-8 text-ink-soft">
                الصفحة دي بتشرح النظام كله بالترتيب: بتفتح حساب إزاي، بتجهّز متجرك إزاي، الطلبات بتيجي منين،
                الحالات الثلاثة معناها إيه، العميل بيتابع إزاي، الفلوس والتوصيل بيمشوا إزاي، وإيه اللي في
                الخطة المجانية.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link href="/join">
                  <Button size="lg">
                    إنشاء حساب مجاني
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </Link>
                <Link href="/login">
                  <Button size="lg" variant="outline">
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                    عندي حساب، دخول
                  </Button>
                </Link>
              </div>
              <ul className="mt-7 flex flex-wrap gap-x-5 gap-y-2 text-[12.5px] font-medium text-ink-mute">
                {["ثلاث حالات منفصلة لكل طلب", "رابط تتبع بدون حساب", "خطة مجانية تبدأ من أول طلب"].map((item) => (
                  <li key={item} className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-brand-600" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Table of contents */}
        <nav aria-label="محتويات الصفحة" className="border-b border-slate-200/70 bg-sand-50">
          <div className="mx-auto w-full max-w-3xl px-4 py-4 sm:px-6">
            <p className="text-[11.5px] font-bold text-ink-mute">اتنقل على طول</p>
            <ul className="mt-2.5 flex flex-wrap gap-2">
              {TOC.map((item) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    className="inline-flex min-h-9 items-center rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-ink-soft transition hover:border-brand-300 hover:text-ink"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </nav>

        <div className="mx-auto w-full max-w-3xl space-y-14 px-4 py-14 sm:px-6">
          <Step
            id="account"
            n="الخطوة ١"
            icon={LogIn}
            title="تفتح حساب تاجر"
            lead="من صفحة الحساب تختار «أنا تاجر»، وتكتب اسم المتجر والبريد الإلكتروني وكلمة السر. بيوصلك كود على بريدك بتكتبه في نفس الشاشة، وبعدها بتدخل على لوحة التحكم."
          >
            <Bullets
              items={[
                "بريد واحد = حساب واحد، والتسجيل بالبريد مش بالموبايل.",
                "حساب التاجر منفصل عن حساب العميل، وكل واحد بيدخل من بابه.",
                "كلمة السر بتتحفظ مشفرة، محدش يقدر يقراها، ومحدش في Orderly بيطلبها منك.",
                "بعد التأكيد فيه أربع خطوات إعداد قصيرة: المتجر، المصدر، الربط، والشحن، وتقدر تكملها بعدين.",
              ]}
            />
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 text-[12.5px] leading-6 text-ink-mute">
              <span className="font-bold text-ink">نسيت كلمة السر؟</span> الاسترجاع بكود على بريدك، بتكتبه وتحدد كلمة
              سر جديدة.
            </div>
          </Step>

          <Step
            id="store"
            n="الخطوة ٢"
            icon={Store}
            title="تجهّز المتجر والمنتجات"
            lead="المتجر صفحة عامة برابط واحد تبعته لعملائك. مش محتاج دومين ولا استضافة ولا مبرمج."
          >
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <Point
                icon={Link2}
                title="رابط المتجر"
                body={
                  <>
                    شكله <Path>/s/اسم-متجرك</Path>، وبتلاقيه جاهز للنسخ في صفحة رابط المتجر والمشاركة.
                  </>
                }
              />
              <Point
                icon={Package}
                title="المنتجات"
                body="اسم وسعر وصورة ومخزون. المنتجات بتظهر في صفحة متجرك، وبتظهر كمان في دليل المتاجر."
              />
              <Point
                icon={Tag}
                title="الشحن والعروض"
                body="سعر توصيل لكل محافظة، توصيل مجاني بعد مبلغ معين، كود خصم، وعرض كمية."
              />
              <Point
                icon={Settings}
                title="إعدادات المتجر"
                body="اسم المتجر، رقم الواتساب اللي العميل بيكلمك عليه، والعملة، وتقدر تقفل المتجر مؤقتًا."
              />
            </div>
            <p className="mt-4 flex items-start gap-2 text-[12.5px] leading-6 text-ink-mute">
              <ExternalLink className="mt-1 h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
              فيه زرار معاينة يفتح متجرك زي ما العميل بيشوفه بالظبط، فتشوف شكله قبل ما تبعته لأي حد.
            </p>
          </Step>

          <Step
            id="orders"
            n="الخطوة ٣"
            icon={ClipboardList}
            title="الطلبات بتوصلك"
            lead="فيه ثلاث طرق للطلب، وكلها بتوصل لنفس الجدول في صفحة الطلبات."
          >
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <Point
                icon={Store}
                title="من رابط المتجر"
                body="العميل يحدد الكميات، ويكتب اسمه ورقمه وعنوانه والمحافظة، ويختار طريقة الدفع، ويبعت الطلب."
              />
              <Point
                icon={ClipboardList}
                title="تسجيل يدوي"
                body="لو الطلب جه على واتساب أو تليفون، تسجله بنفسك من «طلب جديد»: العميل، الأصناف، السعر، والملاحظات."
              />
              <Point
                icon={MessageCircle}
                title="ربط متجر"
                body="Shopify أو EasyOrders. الربط في بعض المنصات لسه تجريبي، فجرّبه بطلب تجريبي قبل ما تعتمد عليه."
              />
            </div>
            <p className="mt-4 text-[12.5px] leading-6 text-ink-mute">
              الطلب الجاي من المتجر بيوصلك بحالة <span className="font-bold text-ink">جديد</span>، وبتقبله أو
              ترفضه، وكل طلب بياخد رابط تتبع خاص. في صفحة الطلبات بتفلتر بالحالة، وتبحث باسم العميل أو رقمه.
            </p>
          </Step>

          <Step
            id="statuses"
            n="الخطوة ٤"
            icon={History}
            title="الحالات الثلاثة"
            lead="كل طلب فيه ثلاث حالات منفصلة، عشان تعرف بالظبط فين المشكلة: الطلب نفسه، الفلوس، والتوصيل."
          >
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {[
                { title: "حالة الطلب", items: ORDER_STATUSES.map((s) => ORDER_STATUS_LABEL[s]) },
                { title: "حالة الدفع", items: PAYMENT_STATUSES.map((s) => PAYMENT_STATUS_LABEL[s]) },
                { title: "حالة التوصيل", items: DELIVERY_STATUSES.map((s) => DELIVERY_STATUS_LABEL[s]) },
              ].map((group) => (
                <div key={group.title} className="surface p-4">
                  <h3 className="text-[13.5px] font-bold text-ink">{group.title}</h3>
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {group.items.map((label) => (
                      <li
                        key={label}
                        className="rounded-full bg-sand-50 px-2.5 py-1 text-[11.5px] font-semibold text-ink-soft ring-1 ring-inset ring-slate-200"
                      >
                        {label}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <Bullets
              items={[
                "كل تغيير في الحالة بيتسجل في سجل الطلب بالتاريخ والوقت، فتعرف إيه اللي حصل ومتى.",
                "العميل بيشوف التحديث من رابط التتبع، فمش محتاج يسألك «وصل فين».",
                "الطلب الملغي أو المرتجع بتعلّمه إنت، والفلوس بترجع بينك وبين العميل.",
              ]}
            />
          </Step>

          <Step
            id="tracking"
            n="الخطوة ٥"
            icon={Link2}
            title="رابط التتبع اللي تبعته للعميل"
            lead={
              <>
                كل طلب بياخد رابط طويل وعشوائي شكله <Path>/track/...</Path>، مش رقم متسلسل، فمحدش يقدر يخمّن طلب حد
                تاني.
              </>
            }
          >
            <div className="mt-5 grid gap-5 sm:grid-cols-[1fr_auto] sm:items-start">
              <Bullets
                items={[
                  "بيفتح بدون تسجيل وبدون كلمة سر.",
                  "بيوري حالة الطلب والأصناف والإجمالي.",
                  "مش بيوري رقم العميل ولا عنوانه.",
                  "إنت اللي بتحدّث الحالة من لوحتك، والعميل بيشوف التغيير على طول.",
                  "العميل اللي عايز يشوف كل طلباته يقدر يعمل حساب عميل ويلاقيها في صفحة طلباته.",
                ]}
              />
              <div className="mx-auto w-full max-w-xs rounded-3xl bg-sand-100 p-3 sm:w-64">
                <TrackingMock />
              </div>
            </div>
          </Step>

          <Step
            id="payments"
            n="الخطوة ٦"
            icon={Wallet}
            title="الفلوس والتوصيل"
            lead="Orderly مش بتحصّل فلوس. الفلوس بتمشي بينك وبين عميلك، وإنت اللي بتسجل إن الطلب اتدفع."
          >
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <Point
                icon={Wallet}
                title="طرق الدفع"
                body="الدفع عند الاستلام، تحويل إنستاباي، أو تحويل فودافون كاش. تفعّل اللي يناسبك، والعميل يختار واحدة في صفحة الطلب."
              />
              <Point
                icon={CreditCard}
                title="بوابات الدفع"
                body="اختيارية: Paymob وKashier وفوري، وكل تاجر بيدخل مفاتيحه بنفسه. جرّب أي بوابة بطلب صغير قبل ما تعتمد عليها."
              />
              <Point
                icon={Truck}
                title="التوصيل"
                body="إنت اللي بتوصّل. سعر التوصيل بتحدده لكل محافظة، وتقدر تخلي التوصيل مجاني بعد مبلغ معين."
              />
              <Point
                icon={FileText}
                title="الفواتير"
                body="اطبع فاتورة أي طلب أو احفظها PDF من صفحة الطلب."
              />
            </div>
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 text-[12.5px] leading-6 text-ink-mute">
              <span className="font-bold text-ink">مهم:</span> Orderly مش شركة شحن ومش بتوصّل الطلبات، ومش بتستلم
              فلوس من العميل. التحصيل والتوصيل مسؤوليتك إنت.
            </div>
          </Step>

          <Step
            id="dashboard"
            n="الخطوة ٧"
            icon={TrendingUp}
            title="اللوحة والتقارير"
            lead="لوحة التحكم هي المكان اللي بتدير منه كل حاجة، وبتفتح على ملخص النهارده."
          >
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <Point icon={CalendarDays} title="ملخص يومي" body="عدد الطلبات الجديدة والإيراد في لمحة، من غير ما تحسب بإيدك." />
              <Point icon={ClipboardList} title="جدول الطلبات" body="كل الطلبات في مكان واحد، بفلترة بالحالة وبحث بالاسم أو الرقم." />
              <Point icon={ShoppingCart} title="سلات متروكة" body="عملاء بدأوا طلب ومكملوش، تقدر تتابعهم وتكمّل معاهم." />
              <Point icon={TrendingUp} title="الأرباح والتقارير" body="الربح الصافي وتكلفة الشحن في تقرير واحد." />
              <Point icon={FileText} title="الفواتير" body="اطبع فاتورة أي طلب أو احفظها PDF." />
              <Point icon={Settings} title="الإعدادات والمساعدة" body="بيانات المتجر، محادثة الدعم، ومساعدة Orderly جوه اللوحة." />
            </div>
          </Step>

          <Step
            id="plan"
            n="الخطة"
            icon={BadgeCheck}
            title="الخطة المجانية"
            lead="تبدأ ببلاش، والحد بيتحسب على عدد الطلبات في الشهر."
          >
            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              {[
                ["السعر", "مجانًا"],
                ["الحد الشهري", `حتى ${formatNumber(limit)} طلب في الشهر`],
                ["البائعين", "عدد بائعين غير محدود في الحساب الواحد"],
                ["لكل طلب", "رابط تتبع وسجل حالات كامل"],
              ].map(([k, v]) => (
                <div key={k} className="surface p-4">
                  <dt className="text-[11px] font-bold text-ink-mute">{k}</dt>
                  <dd className="mt-1 text-[14px] font-bold text-ink">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-[12.5px] leading-6 text-ink-mute">
              الخطط المدفوعة لسه مش مطروحة، وهنعلن عنها لما تكون جاهزة. التفاصيل الكاملة في قسم الأسعار في{" "}
              <Link href="/#pricing" className="font-bold text-brand-700 hover:underline">
                الصفحة الرئيسية
              </Link>
              .
            </p>
          </Step>

          <Step
            id="scope"
            n="قبل ما تبدأ"
            icon={ShieldCheck}
            title="حدود النظام"
            lead="عشان تتوقع النظام صح، دي الحاجات اللي Orderly مش بيعملها:"
          >
            <Bullets
              items={[
                "مش بتحصّل فلوس ولا بتستلمها، الدفع بيتم بينك وبين العميل.",
                "مش شركة توصيل، ومفيش ربط مع شركات الشحن.",
                "مش بتبعت رسايل واتساب للعملاء بدالك، إنت اللي بتكلم عميلك.",
                "مفيش خطط مدفوعة مطروحة دلوقتي.",
                "مفيش تطبيق موبايل، الموقع بيفتح من المتصفح على الموبايل والكمبيوتر.",
              ]}
            />
          </Step>

          {/* FAQ */}
          <section id="faq" className="scroll-mt-24">
            <h2 className="text-[21px] font-extrabold text-ink sm:text-[25px]">أسئلة سريعة</h2>
            <div className="mt-5 divide-y divide-slate-200/80 border-t border-slate-200/80">
              {faqs.map((faq) => (
                <details key={faq.q} className="group py-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[14px] font-bold text-ink">
                    {faq.q}
                    <span
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-100 text-ink-mute transition duration-300 group-open:rotate-45 group-open:bg-brand-50 group-open:text-brand-700"
                      aria-hidden
                    >
                      +
                    </span>
                  </summary>
                  <p className="mt-2 text-[13px] leading-7 text-ink-mute">{faq.a}</p>
                </details>
              ))}
            </div>
          </section>
        </div>

        {/* CTA */}
        <section className="mx-auto w-full max-w-3xl px-4 pb-16 sm:px-6">
          <Reveal className="relative overflow-hidden rounded-3xl bg-ink px-6 py-12 text-center sm:px-12">
            <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 glow-dark" aria-hidden />
            <h2 className="relative text-2xl font-extrabold text-white sm:text-3xl">ابدأ من أول خطوة</h2>
            <p className="relative mx-auto mt-3 max-w-xl text-[14px] leading-7 text-white/70">
              افتح حساب، جهّز متجرك، وسجّل أول طلب. الحد المجاني بيبدأ يشتغل من أول طلب.
            </p>
            <div className="relative mt-7 flex flex-wrap justify-center gap-3">
              <Link href="/join">
                <Button size="lg">إنشاء حساب مجاني</Button>
              </Link>
              <Link href="/contact">
                <Button size="lg" variant="outline" className="border-white/20 bg-white/5 text-white hover:bg-white/10">
                  عندك سؤال؟ كلّمنا
                </Button>
              </Link>
            </div>
          </Reveal>
          <p className="mt-6 text-center text-[12px] text-ink-mute">
            شفت حاجة مش واضحة في الصفحة؟{" "}
            <Link href="/contact" className="font-bold text-brand-700 hover:underline">
              ابعتهالنا
            </Link>{" "}
            ونوضحها.
          </p>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
