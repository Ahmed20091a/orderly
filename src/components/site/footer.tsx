import Link from "next/link";
import { APP_VERSION } from "@/lib/version";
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
        </div>
        <div className="text-[13px]">
          <p className="mb-3 font-bold text-ink">المنصة</p>
          <ul className="space-y-0 text-ink-mute">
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
              <Link className="inline-flex min-h-11 items-center hover:text-ink" href="/forgot-password">
                استرجاع كلمة السر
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
        © {new Date().getFullYear()} Orderly. كل الحقوق محفوظة.{" "}
        <span dir="ltr" className="text-[11px] text-ink-mute/70">
          {APP_VERSION}
        </span>
      </div>
    </footer>
  );
}
