"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Eye, LayoutDashboard, ShoppingBag, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DemoChip } from "@/components/demo/demo-bar";
import { DEMO_PRODUCTS, DEMO_STORE, DEMO_TRACK_ID } from "@/lib/demo/sample";
import { formatMoney } from "@/lib/utils";

/**
 * The storefront a visitor lands on at /demo. It renders the sample catalogue and
 * nothing else: pressing اطلب explains that this is a demo instead of pretending
 * an order was placed.
 */
export function DemoStore() {
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-600 text-white">
            <Store className="h-5 w-5" />
          </span>
          <div>
            <h1 className="flex flex-wrap items-center gap-2 text-[17px] font-extrabold text-ink">
              {DEMO_STORE.name}
              <DemoChip />
            </h1>
            <p className="text-[12px] text-ink-mute">إكسسوارات حريمي · {DEMO_STORE.governorate} · متجر على Orderly</p>
          </div>
        </div>
        <StoreWhatsappNote />
      </header>

      <p className="mt-4 text-right text-[13px] leading-7 text-ink-soft">{DEMO_STORE.tagline}</p>

      <section aria-labelledby="demo-products" className="surface mt-5 p-4">
        <h2 id="demo-products" className="flex items-center gap-2 text-[14px] font-extrabold text-ink">
          <ShoppingBag className="h-4 w-4 text-ink-mute" />
          المنتجات
        </h2>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {DEMO_PRODUCTS.map((product) => (
            <li key={product.id} className="rounded-xl border border-slate-200/80 bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-bold text-ink">{product.name}</p>
                  <p className="mt-0.5 text-[12.5px] text-ink-mute">{formatMoney(product.price, DEMO_STORE.currency)}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setNotice(`«${product.name}» اتضاف لسلة تجريبية. ده متجر وهمي، فمفيش طلب بيتبعت لأي حد.`)}
                >
                  اطلب
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <div role="status" aria-live="polite">
          {notice ? (
            <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2.5 text-[12.5px] font-semibold leading-6 text-amber-900 ring-1 ring-inset ring-amber-200">
              {notice}
            </p>
          ) : null}
        </div>
      </section>

      <section className="surface mt-4 p-4">
        <h2 className="flex items-center gap-2 text-[14px] font-extrabold text-ink">
          <Truck className="h-4 w-4 text-ink-mute" />
          إزاي الطلب بيمشي في المتجر
        </h2>
        <p className="mt-2 text-[12.5px] leading-7 text-ink-soft">
          العميل بيطلب، المتجر يقبل أو يرفض، وبعدها بيحدّث حالة الطلب لحد التسليم. العميل بيتابع كل خطوة من رابط تتبع
          من غير حساب.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <Link href={`/demo/track/${DEMO_TRACK_ID}`} className="block">
            <Button variant="outline" className="w-full justify-between">
              <span className="flex items-center gap-2">
                <Eye className="h-4 w-4" />
                شوف تتبع طلب جاهز
              </span>
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <Link href="/demo/dashboard" className="block">
            <Button variant="outline" className="w-full justify-between">
              <span className="flex items-center gap-2">
                <LayoutDashboard className="h-4 w-4" />
                افتح لوحة الطلبات
              </span>
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </section>

      <section className="surface mt-4 flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="text-[13.5px] font-extrabold text-ink">عايز متجر زيك بالظبط؟</p>
          <p className="mt-1 text-[12px] text-ink-mute">اسم المتجر ورقم الواتساب بس — من غير كارت بنكي ومن غير موقع خاص.</p>
        </div>
        <Link href="/register?from=demo">
          <Button size="lg">
            إنشاء حساب مجاني
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
      </section>
    </div>
  );
}

function StoreWhatsappNote() {
  return (
    <span className="rounded-full bg-slate-100 px-3 py-1.5 text-[11.5px] font-semibold text-ink-mute ring-1 ring-inset ring-slate-200">
      واتساب المتجر مش مفعّل في الديمو
    </span>
  );
}
