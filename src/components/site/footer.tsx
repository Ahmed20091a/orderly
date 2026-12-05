import Link from "next/link";
import { APP_VERSION } from "@/lib/version";
import { EmailCopyButton, EmailLink, EmailMailtoLink } from "./email-link";
import { Logo } from "./navbar";

export function SiteFooter() {
  return (
    <footer className="border-t border-slate-200/80 bg-white">
      <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Link href="/" aria-label="Orderly" className="inline-flex min-h-11 items-center">
            <Logo />
          </Link>
          <p className="mt-3 max-w-sm text-[13px] leading-6 text-ink-mute">
            منصة عربية لإدارة طلبات البائعين على واتساب وفيسبوك وإنستجرام. سجّل الطلب، حدّث حالته،
            وابعت للعميل رابط يتابع منه بدون حساب.
          </p>
          <a
            href="https://www.codehype.ai/product/orderly?utm_source=codehype_badge"
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-block opacity-80 hover:opacity-100"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="https://www.codehype.ai/badges/orderly.svg?variant=find-us&v=20"
              alt="Featured on CodeHype"
              width={180}
              height={65}
              loading="lazy"
              decoding="async"
              className="inline-block h-auto w-full max-w-[140px] border-0"
            />
          </a>
          <a href="https://www.scrolllaunch.com/products/orderly?ref=badge" target="_blank" rel="noopener" className="mt-3 block w-fit opacity-80 hover:opacity-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="https://www.scrolllaunch.com/api/badge/orderly?variant=launched&theme=light"
              alt="Orderly - Featured on ScrollLaunch"
              width={220}
              height={48}
              loading="lazy"
              decoding="async"
              className="h-auto w-full max-w-[180px]"
            />
          </a>
        </div>
        <div className="text-[13px]">
          <p className="mb-3 font-bold text-ink">المنصة</p>
          <ul className="space-y-0 text-ink-mute">
            <li>
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/how-it-works">
                إزاي بيشتغل
              </Link>
            </li>
            <li>
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/#features">
                المميزات
              </Link>
            </li>
            <li>
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/#pricing">
                الأسعار
              </Link>
            </li>
            <li>
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/stores">
                المتاجر
              </Link>
            </li>
            <li>
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/demo">
                جرّب متجر تجريبي
              </Link>
            </li>
            <li>
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/join">
                إنشاء حساب
              </Link>
            </li>
          </ul>
        </div>
        <div className="text-[13px]">
          <p className="mb-3 font-bold text-ink">الحساب</p>
          <ul className="space-y-0 text-ink-mute">
            <li>
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/login">
                تسجيل الدخول
              </Link>
            </li>
            <li>
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/contact">
                تواصل معانا
              </Link>
            </li>
            <li>
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/terms">
                شروط الاستخدام
              </Link>
            </li>
            <li>
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/privacy">
                سياسة الخصوصية
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-slate-200/80 py-5 text-center text-[12px] text-ink-mute">
        <p className="mx-auto mb-3 max-w-2xl px-4 leading-6 text-ink-mute/90">
          Orderly منصة مجانية بتساعد البائعين على السوشيال ميديا ينظموا طلباتهم في مكان واحد: سجّل الطلب وابعت للعميل لينك تتبع. المنصة في تطوير مستمر وتقدر تحمّل نسخة من طلباتك بضغطة زر. بياناتك محمية وكل تاجر بيشوف طلباته بس. الدفع بيتم مباشرة بين البائع والعميل، وOrderly مش بتستلم أي فلوس. للتواصل:{" "}
          <EmailLink
            className="font-bold text-ink hover:underline"
            email="orderlyeg.app@gmail.com"
          />
          <EmailCopyButton email="orderlyeg.app@gmail.com" />
          <EmailMailtoLink email="orderlyeg.app@gmail.com" className="mx-1 hover:text-ink hover:underline" />
          . من تطوير أحمد عيد.
        </p>
        © {new Date().getFullYear()} Orderly. كل الحقوق محفوظة.{" "}
        <span dir="ltr" className="text-[11px] text-ink-mute/70">
          {APP_VERSION}
        </span>
      </div>
    </footer>
  );
}
