"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Bell,
  Check,
  Search,
  X,
  History,
  CalendarDays,
  BadgeCheck,
  Boxes,
  Eye,
  Store,
  ClipboardList,
  LogIn,
  Link2,
  ShieldCheck,
  Truck,
  Wallet,
} from "lucide-react";
import { SiteNavbar } from "@/components/site/navbar";
import { roleHref, roleLabel, useRoleHint } from "@/components/site/role-hint-context";
import { SiteFooter } from "@/components/site/footer";
import { Marketplace } from "@/components/site/marketplace";
import { Reveal } from "@/components/site/reveal";
import { LiveDashboardMock } from "@/components/site/live-mock";
import { HeroRobot } from "@/components/site/hero-robot";
import { TrackingMock } from "@/components/site/tracking-mock";
import { WhatsappOrderDemo } from "@/components/site/whatsapp-order-demo";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useApi } from "@/lib/api";
import { formatNumber } from "@/lib/utils";

const features = [
  { icon: ClipboardList, title: "تسجيل الطلب في ثواني", body: "اسم العميل، رقمه، الأصناف والسعر. الطلب بيتسجل مرة واحدة ويبقى مرجعك بدل الرسايل المتناثرة." },
  { icon: Truck, title: "ثلاث حالات منفصلة", body: "حالة الطلب وحالة الدفع وحالة التوصيل كل واحدة لوحدها، فتعرف بالظبط فين المشكلة." },
  { icon: Link2, title: "رابط تتبع للعميل", body: "ابعت للعميل رابط عشوائي طويل يفتح صفحة طلبه بدون تسجيل ولا كلمة سر." },
  { icon: Boxes, title: "كل طلباتك في جدول واحد", body: "فلترة بالحالة وترتيب بالأحدث، وكل الطلبات قدامك في مكان واحد." },
  { icon: Search, title: "بحث بالاسم أو الرقم", body: "دوّر على أي عميل أو أي طلب في ثانية بدل ما تنزل في المحادثات." },
  { icon: CalendarDays, title: "ملخص يومي", body: "عدد الطلبات الجديدة والإيراد في لمحة، من غير ما تحسب بإيدك." },
  { icon: Wallet, title: "دفع يدوي في الأول", body: "إنستاباي أو فودافون كاش أو كاش عند الاستلام. تسجّل إن العميل دفع، والبوابة تجي بعدين." },
  { icon: History, title: "سجل حالات الطلب", body: "كل تغيير في حالة الطلب متسجل، فتعرف إيه اللي حصل ومتى." },
  { icon: ShieldCheck, title: "بياناتك معزولة", body: "كل بائع بيشوف طلباته هو بس. محدش غيرك يقدر يفتح طلباتك أو بيانات عملائك." },
];

const steps = [
  {
    title: "أنشئ متجرك",
    body: "اسم المتجر ورقم الواتساب بس، والحد المجاني بيبدأ يشتغل من أول طلب.",
  },
  {
    title: "سجّل الطلبات",
    body: "من واتساب أو فيسبوك أو إنستجرام، تحوّل المحادثة لطلب منظم بأصنافه وسعره.",
  },
  {
    title: "ابعت الرابط للعميل",
    body: "العميل يفتح صفحة الطلب ويشوف حالته لحظة بلحظة، وانت بتحدّث الحالة من لوحتك.",
  },
];

const faqs = [
  {
    q: "محتاج موقع خاص أو دومين؟",
    a: "لأ. تقدر تبدأ بسجل الطلبات بس، ولو عايز تفعّل صفحة متجر مجانية برابط واحد تبعته لعملائك، من غير دومين ولا استضافة.",
  },
  {
    q: "إزاي أبدأ أبيع أونلاين في مصر بـ Orderly؟",
    a: "سجّل حساب تاجر، ضيف منتجاتك، وفعّل رابط المتجر. العميل يطلب منه أو من رسالة واتساب، وانت تتابع الطلب والدفع عند الاستلام والتوصيل من لوحة واحدة.",
  },
  {
    q: "هل Orderly برنامج إدارة طلبات؟",
    a: "أيوه. هي نظام لإدارة طلبات البيع أونلاين: تسجيل الطلبات، حالة الشحن والدفع، تتبع الطلب للعميل، وحساب الربح.",
  },
  {
    q: "العميل محتاج حساب؟",
    a: "لأ. رابط الطلب بيفتح صفحة مستقلة فيها حالة الطلب والأصناف والإجمالي بدون تسجيل.",
  },
  {
    q: "هل رابط الطلب قابل للتخمين؟",
    a: "لأ. كل طلب بياخد رابط طويل وعشوائي مش بيتخمن، مش رقم متسلسل. محدش يقدر يوصل لطلب غير اللي معاه الرابط بتاعه.",
  },
  {
    q: "الدفع إزاي؟",
    a: "في النسخة الأولى الدفع يدوي: إنستاباي، فودافون كاش، أو كاش عند الاستلام. بوابة الدفع مؤجلة.",
  },
];

export default function LandingPage() {
  const role = useRoleHint();
  const api = useApi();
  const [limit, setLimit] = useState(50);

  useEffect(() => {
    api.getPlatformSettings().then((settings) => setLimit(settings.freePlanMonthlyOrders));
  }, [api]);

  return (
    <div className="min-h-screen bg-sand-50">
      <SiteNavbar />

      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-ink focus:shadow-lg">
        تخطي للمحتوى
      </a>
      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute inset-0 grid-lines opacity-60" aria-hidden />
          <div
            className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[720px] -translate-x-1/2 glow-light"
            aria-hidden
          />
          <div className="relative mx-auto grid w-full max-w-6xl items-center gap-12 px-4 pb-16 pt-14 sm:px-6 lg:grid-cols-[1.05fr_.95fr] lg:pb-24 lg:pt-20">
            <div className="stagger">
              <Badge tone="bg-white text-brand-700 ring-brand-200">
                <Store className="h-3.5 w-3.5" />
                برنامج إدارة طلبات وصفحة متجر للبائعين في مصر
              </Badge>
              <h1 className="mt-5 text-balance text-[34px] font-extrabold leading-[1.25] text-ink sm:text-[46px] sm:leading-[1.2]">
                كل طلباتك من واتساب وفيسبوك وإنستجرام{" "}
                <span className="relative mx-2 inline-block">
                  <span className="relative z-10 text-brand-700">في لوحة واحدة</span>
                  <span className="absolute inset-x-0 bottom-1 z-0 h-3 rounded hero-mark" />
                </span>
              </h1>
              <p className="mt-5 max-w-xl text-[15px] leading-8 text-ink-soft">
                فعّل صفحة متجر مجانية أو سجّل طلباتك بس. تابع حالة الطلب والدفع عند الاستلام والتوصيل،
                وابعت للعميل رابط يتابع منه طلبه بدون حساب. مناسب لو بتبيع أونلاين في مصر من غير تعقيد.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link href={role ? roleHref(role) : "/join"}>
                  <Button size="lg">
                    {role ? roleLabel(role) : "إنشاء حساب مجاني"}
                    <ArrowLeft className="h-4 w-4 transition-transform duration-300 group-hover/btn:-translate-x-1" />
                  </Button>
                </Link>
                {role ? null : (
                  <Link href="/login">
                    <Button size="lg" variant="outline">
                      <LogIn className="h-4 w-4" />
                      عندي حساب، دخول
                    </Button>
                  </Link>
                )}
              </div>
              <Link
                href="/demo"
                className="group mt-5 flex w-full max-w-xl items-center gap-3 rounded-2xl border border-dashed border-brand-300 bg-white p-3 text-right shadow-soft transition hover:border-brand-500 hover:shadow-lift"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                  <Eye className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-[13.5px] font-extrabold text-ink">
                    شوف الموقع شغال — متجر تجريبي جاهز
                    <span className="rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-bold text-white">جديد</span>
                  </span>
                  <span className="mt-0.5 block text-[12px] leading-6 text-ink-mute">
                    متجر وهمي فيه ٥ طلبات بحالات مختلفة، افتحه من غير تسجيل ولا حساب.
                  </span>
                </span>
                <ArrowLeft className="h-4 w-4 shrink-0 text-brand-700 transition-transform group-hover:-translate-x-1" />
              </Link>
              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[12.5px] font-medium text-ink-mute">
                {["بدون كارت بنكي", "بدون موقع خاص", "واجهة عربية RTL"].map((item) => (
                  <li key={item} className="flex items-center gap-1.5">
                    <BadgeCheck className="h-4 w-4 text-brand-600" />
                    {item}
                  </li>
                ))}
              </ul>
              <div className="relative mt-6 w-52 sm:w-72 lg:w-96" aria-hidden>
                <div className="absolute inset-0 -m-10 glow-light" />
                <HeroRobot className="relative h-auto w-full drop-shadow-xl" />
              </div>
            </div>

            {/* Product mock */}
            <div className="relative animate-fade-up animation-delay-200 pb-24">
              <span className="absolute -top-4 right-4 z-10 hidden items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-ink shadow-soft animate-float-slower sm:flex" aria-hidden>
                <Bell className="h-3.5 w-3.5 text-brand-600" />
                طلب جديد وصل
              </span>
              <span className="absolute -left-3 top-24 z-10 hidden items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-bold text-ink shadow-soft animate-float-slow lg:flex" aria-hidden>
                <Check className="h-3.5 w-3.5 text-brand-600" />
                الدفع اتسجل
              </span>
              <LiveDashboardMock />
            </div>
          </div>
        </section>

        {/* Channels strip */}
        <section aria-label="القنوات المدعومة" className="border-y border-slate-200/70 bg-white/70">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-8 gap-y-3 px-4 py-4 sm:px-6">
            <p className="text-[12px] font-bold text-ink-mute">للطلبات اللي بتجيلك من</p>
            <div dir="ltr" className="marquee-mask relative min-w-0 flex-1 overflow-hidden">
              <ul className="flex w-max animate-marquee">
                {[0, 1].flatMap((k) =>
                  ["واتساب", "فيسبوك", "إنستجرام", "تيك توك", "مكالمات", "رسائل SMS", "المحل"].map((c) => (
                    <li key={`${k}-${c}`} aria-hidden={k === 1} className="mr-3 whitespace-nowrap rounded-full border border-slate-200 bg-sand-50 px-4 py-1.5 text-[12.5px] font-semibold text-ink-soft">
                      {c}
                    </li>
                  )),
                )}
              </ul>
            </div>
          </div>
        </section>

        {/* WhatsApp conversation to order demo (illustrative, fictional data) */}
        <WhatsappOrderDemo />

        {/* At a glance */}
        <section id="stores" aria-labelledby="stores-h" className="mx-auto w-full max-w-6xl px-4 pt-16 sm:px-6">
          <div className="mb-6 max-w-2xl">
            <h2 id="stores-h" className="text-2xl font-extrabold text-ink sm:text-3xl">متاجر على Orderly</h2>
            <p className="mt-2 text-[14px] leading-7 text-ink-mute">اتفرج على المتاجر المفتوحة ومنتجاتها، وافتح أي متجر تبعت منه طلبك.</p>
          </div>
          <Marketplace compact />
        </section>

        <section id="glance" className="mx-auto w-full max-w-6xl px-4 pt-16 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-[.9fr_1.1fr] lg:items-center">
            <Reveal>
              <p className="text-[12px] font-bold tracking-wide text-brand-700">إيه هو Orderly</p>
              <h2 className="mt-2 text-3xl font-extrabold leading-[1.3] text-ink">سجل طلبات بسيط للبائع، ورابط تتبع للعميل</h2>
              <p className="mt-3 text-[14.5px] leading-8 text-ink-soft">
                لو بتبيع على واتساب أو فيسبوك أو إنستجرام، Orderly بيحوّل المحادثة لطلب منظم. مش منصة متاجر ومش بوت، هو المكان اللي بتتابع منه كل طلب.
              </p>
              <dl className="mt-6 grid gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 text-[13px] sm:grid-cols-2">
                {[
                  ["النوع", "سجل طلبات ورابط تتبع"],
                  ["الخطة الحالية", `مجانية، حتى ${formatNumber(limit)} طلب في الشهر`],
                  ["الدفع", "يدوي: إنستاباي، فودافون كاش، كاش"],
                  ["اللغة", "عربي بالكامل، من اليمين لليسار"],
                ].map(([k, v]) => (
                  <div key={k} className="bg-white p-3.5">
                    <dt className="text-[11px] font-bold text-ink-mute">{k}</dt>
                    <dd className="mt-1 font-semibold text-ink">{v}</dd>
                  </div>
                ))}
              </dl>
            </Reveal>
            <Reveal delay={1} className="grid gap-4 sm:grid-cols-2">
              {[
                { icon: ClipboardList, t: "طلب منظم", d: "كل طلب بأصنافه وسعره وحالته في مكان واحد." },
                { icon: Link2, t: "رابط للعميل", d: "العميل يتابع طلبه من غير حساب." },
                { icon: Wallet, t: "فلوسك واضحة", d: "تسجّل حالة الدفع لكل طلب بنفسك." },
                { icon: ShieldCheck, t: "بياناتك لوحدك", d: "كل بائع يشوف طلباته فقط." },
              ].map((c) => (
                <div key={c.t} className="surface group p-5 transition duration-300 hover:-translate-y-1 hover:shadow-lift">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">
                    <c.icon className="h-5 w-5" />
                  </span>
                  <h3 className="mt-3 text-[14.5px] font-bold text-ink">{c.t}</h3>
                  <p className="mt-1.5 text-[12.5px] leading-6 text-ink-mute">{c.d}</p>
                </div>
              ))}
            </Reveal>
          </div>
        </section>

        {/* Before / after */}
        <section aria-labelledby="ba" className="mx-auto w-full max-w-6xl px-4 pt-16 sm:px-6">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="text-[12px] font-bold tracking-wide text-brand-700">الفرق</p>
            <h2 id="ba" className="mt-2 text-3xl font-extrabold text-ink">الطلبات في الرسايل، ولا في مكان واحد؟</h2>
          </Reveal>
          <div className="relative mt-9 grid gap-4 md:grid-cols-2">
            <Reveal delay={1} className="surface p-6">
              <p className="text-[13px] font-extrabold text-brand-700">مع Orderly</p>
              <div className="mt-4 rounded-2xl bg-sand-50 p-4">
                <div className="flex items-center justify-between text-[12px] font-bold text-ink">
                  <span>طلب منى عبد الرحمن</span>
                  <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[10px] text-brand-700 ring-1 ring-inset ring-brand-200">مؤكد</span>
                </div>
                <p className="mt-2 text-[11.5px] text-ink-mute">2 صنف · 770 ج.م · دفع: تم</p>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200"><span className="block h-full w-2/3 rounded-full bg-brand-500" /></div>
              </div>
              <ul className="mt-4 space-y-2.5 text-[13px] text-ink-soft">
                {["كل طلب بأصنافه وسعره وحالته", "حالة الدفع والتوصيل منفصلة", "رابط تتبع جاهز تبعته للعميل", "سجل لكل تغيير في الحالة"].map((t) => (
                  <li key={t} className="flex gap-2"><Check className="h-4 w-4 shrink-0 text-brand-600" />{t}</li>
                ))}
              </ul>
            </Reveal>
            <Reveal className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6">
              <p className="text-[13px] font-extrabold text-ink-mute">من غير Orderly</p>
              <div className="mt-4 space-y-2 rounded-2xl bg-white p-4 text-[12px]">
                <p className="w-fit rounded-xl rounded-tr-sm bg-emerald-50 px-3 py-1.5 text-ink-soft">عايزة اتنين من اللي بعتهولي امبارح</p>
                <p className="mr-auto w-fit rounded-xl rounded-tl-sm bg-slate-100 px-3 py-1.5 text-ink-soft">تمام، العنوان؟</p>
                <p className="w-fit rounded-xl rounded-tr-sm bg-emerald-50 px-3 py-1.5 text-ink-soft">الطلب وصل فين؟</p>
              </div>
              <ul className="mt-4 space-y-2.5 text-[13px] text-ink-mute">
                {["الطلب ضايع وسط المحادثات", "تسأل نفسك الدفع اتعمل ولا لأ", "العميل يسأل عن طلبه كل شوية", "مفيش مرجع تاخد منه قرار"].map((t) => (
                  <li key={t} className="flex gap-2"><X className="h-4 w-4 shrink-0 text-rose-400" />{t}</li>
                ))}
              </ul>
            </Reveal>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <Reveal className="max-w-2xl">
            <p className="text-[12px] font-bold tracking-wide text-brand-700">المميزات</p>
            <h2 className="mt-2 text-3xl font-extrabold text-ink">مبنية لحاجة البائع الحقيقية</h2>
            <p className="mt-3 text-[14.5px] leading-7 text-ink-soft">
              أدوات بسيطة وواضحة تغطي رحلة الطلب من الرسالة لحد التسليم، من غير تعقيد.
            </p>
          </Reveal>
          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature, fi) => (
              <Reveal
                key={feature.title}
                delay={(fi % 3) as 0 | 1 | 2}
                className={`surface group relative overflow-hidden p-5 transition duration-300 hover:-translate-y-1 hover:shadow-lift`}
              >
                
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">
                  <feature.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-[15px] font-bold text-ink">{feature.title}</h3>
                <p className="mt-2 text-[13px] leading-6 text-ink-mute">{feature.body}</p>
              </Reveal>
            ))}
          </div>
        </section>

        {/* Tracking highlight (dark) */}
        <section aria-labelledby="trk" className="mx-auto mt-16 w-full max-w-6xl px-4 sm:px-6">
          <div className="relative overflow-hidden rounded-3xl bg-ink px-6 py-12 sm:px-12">
            <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 glow-dark" aria-hidden />
            <div className="relative grid items-center gap-10 lg:grid-cols-2">
              <Reveal>
                <p className="text-[12px] font-bold tracking-wide text-brand-300">رابط التتبع</p>
                <h2 id="trk" className="mt-2 text-3xl font-extrabold leading-[1.3] text-white">العميل يعرف طلبه وصل فين من غير ما يسألك</h2>
                <ul className="mt-6 space-y-3 text-[14px] leading-7 text-white/75">
                  {[
                    "رابط خاص لكل طلب، طويل وعشوائي ومش بيتخمن",
                    "الصفحة بتفتح من غير تسجيل ولا كلمة سر",
                    "العميل يشوف حالة طلبه والأصناف والإجمالي",
                    "انت اللي بتحدّث الحالة من لوحتك",
                  ].map((t) => (
                    <li key={t} className="flex gap-2.5"><Check className="mt-1.5 h-4 w-4 shrink-0 text-brand-300" />{t}</li>
                  ))}
                </ul>
              </Reveal>
              <Reveal delay={1}><TrackingMock /></Reveal>
            </div>
          </div>
        </section>

        {/* How */}
        <section id="how" className="border-y border-slate-200/80 bg-white">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-xl">
                <p className="text-[12px] font-bold tracking-wide text-brand-700">إزاي بيشتغل</p>
                <h2 className="mt-2 text-3xl font-extrabold text-ink">ثلاث خطوات من الرسالة للتسليم</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link href="/how-it-works">
                  <Button variant="ghost">شرح النظام بالتفصيل</Button>
                </Link>
                <Link href="/join">
                  <Button variant="outline">
                    جرّبه دلوقتي
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                </Link>
              </div>
            </div>
            <div className="relative mt-9 grid gap-4 md:grid-cols-3">
              <div className="pointer-events-none absolute inset-x-[16%] top-[34px] hidden h-px border-t-2 border-dashed border-brand-200 md:block" aria-hidden />
              {steps.map((step, index) => (
                <Reveal key={step.title} delay={index as 0 | 1 | 2} className="relative rounded-2xl border border-slate-200/80 bg-sand-50 p-5 transition duration-300 hover:-translate-y-1 hover:border-brand-200">
                  <span className="text-[40px] font-extrabold leading-none text-brand-600">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="mt-2 text-[15px] font-bold text-ink">{step.title}</h3>
                  <p className="mt-2 text-[13px] leading-6 text-ink-mute">{step.body}</p>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-[12px] font-bold tracking-wide text-brand-700">الأسعار</p>
            <h2 className="mt-2 text-3xl font-extrabold text-ink">ابدأ ببلاش، وقرر بعدين</h2>
            <p className="mt-3 text-[14.5px] leading-7 text-ink-soft">
              الخطة المجانية فيها حتى 50 طلب في الشهر حالياً، وتكفي تجرب المنصة على شغل حقيقي.
            </p>
          </div>

          <div className="mx-auto mt-9 grid max-w-3xl gap-4 md:grid-cols-2">
            <Reveal className="surface relative overflow-hidden p-6 ring-2 ring-brand-500/20 transition duration-300 hover:-translate-y-1 hover:shadow-lift">
              <span className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-brand-300 via-brand-500 to-brand-300" aria-hidden />
              <Badge tone="bg-brand-50 text-brand-700 ring-brand-200">الخطة الحالية</Badge>
              <p className="mt-4 text-[15px] font-bold text-ink">مجاني</p>
              <p className="mt-2 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold text-ink">0</span>
                <span className="text-sm font-semibold text-ink-mute">ج.م / شهر</span>
              </p>
              <ul className="mt-5 space-y-2.5 text-[13px] text-ink-soft">
                <li className="flex gap-2">
                  <BadgeCheck className="h-4 w-4 shrink-0 text-brand-600" />
                  حتى {formatNumber(limit)} طلب في الشهر
                </li>
                <li className="flex gap-2">
                  <BadgeCheck className="h-4 w-4 shrink-0 text-brand-600" />
                  عدد بائعين غير محدود في الحساب الواحد
                </li>
                <li className="flex gap-2">
                  <BadgeCheck className="h-4 w-4 shrink-0 text-brand-600" />
                  رابط تتبع للعميل لكل طلب
                </li>
                <li className="flex gap-2">
                  <BadgeCheck className="h-4 w-4 shrink-0 text-brand-600" />
                  سجل حالات كامل للطلب
                </li>
              </ul>
              <Link href={role ? roleHref(role) : "/join"} className="mt-6 block">
                <Button className="w-full">{role ? roleLabel(role) : "إنشاء حساب مجاني"}</Button>
              </Link>
            </Reveal>

            <Reveal delay={1} className="rounded-2xl border border-dashed border-slate-300 bg-white/50 p-6">
              <Badge>قريبًا</Badge>
              <p className="mt-4 text-[15px] font-bold text-ink">خطط مدفوعة</p>
              <p className="mt-2 flex items-baseline gap-1">
                <span className="text-4xl font-extrabold text-ink-mute">—</span>
              </p>
              <p className="mt-4 text-[13px] leading-6 text-ink-mute">
                حدود أعلى، فروع متعددة، وربط تلقائي مع رسايل واتساب. لسه مش مطروحة، وهنعلن عنها
                لما تكون جاهزة.
              </p>
            </Reveal>
          </div>
        </section>

        {/* Verifiable product facts (no testimonials, no customer numbers) */}
        <section aria-labelledby="facts" className="mx-auto w-full max-w-6xl px-4 pb-4 sm:px-6">
          <Reveal className="rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8">
            <h2 id="facts" className="text-xl font-extrabold text-ink">حاجات تقدر تتأكد منها بنفسك</h2>
            <dl className="mt-6 grid gap-4 sm:grid-cols-3">
              {[
                { k: "رابط خاص", v: "لكل طلب رابط طويل وعشوائي مش بيتخمن" },
                { k: "3 حالات", v: "طلب ودفع وتوصيل، كل واحدة منفصلة" },
                { k: "بدون حساب", v: "العميل يفتح رابط الطلب من غير تسجيل" },
              ].map((f, fi) => (
                <Reveal key={f.k} delay={fi as 0 | 1 | 2} className="rounded-2xl bg-sand-50 p-4">
                  <dt className="text-2xl font-extrabold text-brand-700">{f.k}</dt>
                  <dd className="mt-1 text-[12.5px] leading-6 text-ink-mute">{f.v}</dd>
                </Reveal>
              ))}
            </dl>
          </Reveal>
        </section>

        {/* FAQ */}
        <section id="faq" className="border-t border-slate-200/80 bg-white">
          <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
            <h2 className="text-3xl font-extrabold text-ink">أسئلة متكررة</h2>
            <div className="mt-7 divide-y divide-slate-200/80">
              {faqs.map((faq) => (
                <details key={faq.q} className="group py-4">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[14.5px] font-bold text-ink">
                    {faq.q}
                    <span className="grid h-6 w-6 place-items-center rounded-full bg-slate-100 text-ink-mute transition duration-300 group-open:rotate-45 group-open:bg-brand-50 group-open:text-brand-700" aria-hidden>+</span>
                  </summary>
                  <p className="mt-2 animate-fade-up text-[13.5px] leading-7 text-ink-mute">{faq.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <Reveal className="relative overflow-hidden rounded-3xl bg-ink px-6 py-12 text-center sm:px-12">
            <div
              className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 glow-dark"
              aria-hidden
            />
            <h2 className="relative text-2xl font-extrabold text-white sm:text-3xl">
              جهّز متجرك في دقيقتين
            </h2>
            <p className="relative mx-auto mt-3 max-w-xl text-[14px] leading-7 text-white/70">
              سجّل حساب، ضيف أول طلب، وابعت الرابط للعميل. من غير التزام ومن غير بيانات دفع.
            </p>
            <div className="relative mt-7 flex flex-wrap justify-center gap-3">
              {role ? (
                <Link href={roleHref(role)}>
                  <Button size="lg">{roleLabel(role)}</Button>
                </Link>
              ) : (
                <>
                  <Link href="/join">
                    <Button size="lg">إنشاء حساب مجاني</Button>
                  </Link>
                  <Link href="/login">
                    <Button size="lg" variant="outline" className="border-white/20 bg-white/5 text-white hover:bg-white/10">
                      عندي حساب
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </Reveal>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
