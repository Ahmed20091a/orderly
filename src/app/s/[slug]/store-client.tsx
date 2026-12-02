"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Minus, MessageCircle, Package, Plus, ShoppingBag, Store, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, Select, Textarea } from "@/components/ui/field";
import { Meter } from "@/components/ui/meter";
import { StoreReviews } from "@/components/site/store-reviews";
import { ThemeToggle } from "@/components/site/theme-toggle";
import { useApi } from "@/lib/api";
import { GOVERNORATES, computeQuote, isTransferOption, type PayOption, type Quote } from "@/lib/pricing";
import { supportWhatsappLink } from "@/lib/support-link";
import { fieldErrors, storeOrderSchema } from "@/lib/validation";
import { cn, formatMoney } from "@/lib/utils";
import type { PublicStore, Session } from "@/lib/types";

const PAY_LABEL: Record<PayOption, string> = {
  cash: "الدفع عند الاستلام",
  instapay: "تحويل إنستاباي",
  vodafone_cash: "تحويل فودافون كاش",
  paymob: "بطاقة أو محفظة (Paymob)",
  kashier: "بطاقة أو محفظة (Kashier)",
  fawry: "الدفع من منفذ فوري",
};

/** One random key per order form, so a double click or a retry cannot create two orders. */
function newOrderKey() {
  return (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "").slice(0, 40);
}

export default function StoreClient() {
  const api = useApi();
  const params = useParams<{ slug: string }>();
  const [store, setStore] = useState<PublicStore | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [form, setForm] = useState({ customerName: "", customerPhone: "", customerAddress: "", notes: "", website: "" });
  const [governorate, setGovernorate] = useState("");
  const [payment, setPayment] = useState<PayOption>("cash");
  const [codeInput, setCodeInput] = useState("");
  const [appliedCode, setAppliedCode] = useState("");
  const [codeMessage, setCodeMessage] = useState("");
  const [serverQuote, setServerQuote] = useState<Quote | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ publicId: string; total: number; shipping: number; reference?: string; payNote?: string } | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const orderKey = useRef(newOrderKey());
  const leadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    api.getPublicStore(params.slug).then((result) => {
      if (result.ok) setStore(result.data);
      else setLoadError(result.error);
      setLoading(false);
    });
    api.getSession().then(setSession);
  }, [api, params.slug]);

  const lines = useMemo(
    () => Object.entries(qty).filter(([, q]) => q > 0).map(([productId, quantity]) => ({ productId, quantity })),
    [qty],
  );

  const quote = useMemo(() => {
    if (!store?.config) return null;
    const priced = lines.map((line) => ({
      price: store.products.find((p) => p.id === line.productId)?.price ?? 0,
      quantity: line.quantity,
    }));
    const local = computeQuote({ lines: priced, governorate: governorate || null, config: { ...emptyConfig(store), coupons: [] } });
    if (serverQuote && appliedCode) return { ...serverQuote, shipping: serverQuote.shipping };
    return local;
  }, [store, lines, governorate, serverQuote, appliedCode]);

  useEffect(() => {
    if (!store || !appliedCode || lines.length === 0) {
      setServerQuote(null);
      return;
    }
    let active = true;
    api.quoteStoreOrder(params.slug, lines, governorate, appliedCode).then((r) => {
      if (!active) return;
      if (r.ok) {
        setServerQuote(r.data);
        if (r.data.couponState === "applied") setCodeMessage("تم تطبيق الكود");
        else if (r.data.couponState === "minimum") setCodeMessage(`الكود بيشتغل من ${formatMoney(r.data.couponMinimum, store.currency)}`);
        else setCodeMessage("الكود غير صحيح");
      }
    });
    return () => {
      active = false;
    };
  }, [api, params.slug, store, appliedCode, lines, governorate]);

  function change(id: string, delta: number) {
    setQty((prev) => ({ ...prev, [id]: Math.max(0, Math.min(20, (prev[id] ?? 0) + delta)) }));
  }

  function applyCode() {
    const code = codeInput.trim();
    if (!code) {
      setAppliedCode("");
      setCodeMessage("");
      setServerQuote(null);
      return;
    }
    if (lines.length === 0) {
      setCodeMessage("اختار منتج الأول");
      return;
    }
    setAppliedCode(code);
  }

  function rememberVisitor() {
    if (leadTimer.current) clearTimeout(leadTimer.current);
    leadTimer.current = setTimeout(() => {
      if (lines.length > 0 && form.customerPhone.trim().length >= 8) {
        void api.captureLead(params.slug, { name: form.customerName, phone: form.customerPhone, lines });
      }
    }, 400);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitError("");
    const payload = { ...form, lines, governorate, couponCode: appliedCode || undefined, paymentMethod: activePayment, idempotencyKey: orderKey.current };
    const parsed = storeOrderSchema.safeParse(payload);
    const errs: Record<string, string> = parsed.success ? {} : fieldErrors(parsed.error);
    if (!governorate) errs.governorate = "اختار المحافظة";
    if (!parsed.success || !governorate) {
      setErrors(errs);
      const lineIssue = Object.entries(errs).find(([k]) => k.startsWith("lines"));
      if (lineIssue) setSubmitError(lineIssue[1]);
      return;
    }
    setErrors({});
    setSending(true);
    const result = await api.submitStoreOrder(params.slug, {
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      customerAddress: parsed.data.customerAddress,
      notes: parsed.data.notes ?? "",
      lines: parsed.data.lines,
      governorate,
      couponCode: appliedCode || undefined,
      paymentMethod: activePayment,
      website: parsed.data.website,
      idempotencyKey: orderKey.current,
    });
    setSending(false);
    if (!result.ok) {
      setSubmitError(result.error);
      return;
    }
    const total = quote?.total ?? 0;
    let reference: string | undefined;
    let payNote: string | undefined;
    if (activePayment === "paymob" || activePayment === "kashier" || activePayment === "fawry") {
      const started = await api.startGatewayPayment(result.data.publicId, activePayment, {
        slug: params.slug,
        amount: total,
        customerName: parsed.data.customerName,
        customerPhone: parsed.data.customerPhone,
      });
      const outcome: { url?: string | null; reference?: string | null } = started.ok ? started.data : {};
      if (outcome.url) {
        window.location.assign(outcome.url);
        return;
      }
      if (outcome.reference) reference = outcome.reference;
      else payNote = "الطلب اتسجل لكن الدفع الإلكتروني مش شغال دلوقتي. المتجر هيتواصل معاك لإتمام الدفع.";
    }
    orderKey.current = newOrderKey();
    setSent({ publicId: result.data.publicId, total, shipping: quote?.shipping ?? 0, reference, payNote });
    setQty({});
    setAppliedCode("");
    setCodeInput("");
    setCodeMessage("");
  }

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-sand-50">
      <main id="main" className="mx-auto max-w-2xl px-4 py-8">{children}</main>
    </div>
  );

  if (loading) {
    return (
      <div className="grid min-h-screen place-items-center bg-sand-50">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
      </div>
    );
  }

  if (!store) {
    return shell(
      <div className="surface mx-auto mt-16 max-w-sm p-8 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-600">
          <Package className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-[16px] font-extrabold text-ink">المتجر غير متاح</h1>
        <p className="mt-2 text-[12.5px] leading-6 text-ink-mute">{loadError || "الرابط غير صحيح أو المتجر مقفول دلوقتي."}</p>
      </div>,
    );
  }

  const config = store.config;
  // the enabled methods decide what the customer can pick; a store with cash off never offers it
  const activePayment: PayOption = config && config.payOptions.length > 0 && !config.payOptions.includes(payment) ? config.payOptions[0] : payment;
  const transferDetail = activePayment === "instapay" || activePayment === "vodafone_cash" ? (config?.payDetails[activePayment] || config?.transferHandle || "") : "";
  const cashNote = activePayment === "cash" ? config?.payDetails.cash || "" : "";
  const contactLink = store.contactWhatsapp
    ? supportWhatsappLink(store.contactWhatsapp, `أهلاً ${store.storeName}، عندي سؤال عن طلبي.`)
    : null;

  if (sent) {
    const orderLink = store.contactWhatsapp
      ? supportWhatsappLink(store.contactWhatsapp, `أهلاً ${store.storeName}، أنا بعتّ طلب. رقم المتابعة: ${sent.publicId.slice(0, 8)}`)
      : null;
    return shell(
      <div className="surface mx-auto mt-10 max-w-md p-8 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-50 text-brand-600">
          <CheckCircle2 className="h-7 w-7" />
        </span>
        <h1 className="mt-4 text-lg font-extrabold text-ink">وصل طلبك للمتجر</h1>
        <p className="mt-2 text-[13px] leading-6 text-ink-mute">
          {store.storeName} هيراجع الطلب ويقبله أو يرفضه. الإجمالي {formatMoney(sent.total, store.currency)}
          {sent.shipping > 0 ? ` شامل التوصيل ${formatMoney(sent.shipping, store.currency)}` : ""}.
        </p>
        {sent.reference ? (
          <div className="mt-4 rounded-xl bg-sand-100 p-3 text-[13px] leading-6 text-ink-soft">
            ادفع في أي منفذ فوري بالرقم المرجعي
            <div dir="ltr" className="mt-1 text-lg font-extrabold tracking-wider text-ink">{sent.reference}</div>
          </div>
        ) : null}
        {sent.payNote ? <p className="mt-3 text-[12.5px] leading-6 text-amber-700">{sent.payNote}</p> : null}
        {sent.publicId ? (
          <Link href={`/track/${sent.publicId}`} className="mt-5 block">
            <Button className="w-full">تابع حالة الطلب</Button>
          </Link>
        ) : null}
        {orderLink ? (
          <a href={orderLink} target="_blank" rel="noopener noreferrer" className="mt-2 block">
            <Button variant="outline" className="w-full">
              <MessageCircle className="h-4 w-4" />
              كلّم المتجر على واتساب
            </Button>
          </a>
        ) : null}
        {!session ? (
          <p className="mt-4 text-[12.5px] text-ink-mute">
            عايز تشوف كل طلباتك في مكان واحد؟{" "}
            <Link href={`/account/register?next=/s/${params.slug}`} className="font-semibold text-brand-700 hover:underline">
              اعمل حساب
            </Link>
          </p>
        ) : null}
        <button type="button" onClick={() => setSent(null)} className="mt-4 text-[12.5px] font-semibold text-ink-soft hover:text-ink">
          اطلب حاجة تانية
        </button>
      </div>,
    );
  }

  const progress =
    config && config.freeAbove > 0 && quote ? Math.min(100, Math.round(((quote.subtotal - quote.discount) / config.freeAbove) * 100)) : 0;

  return shell(
    <>
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-600 text-white">
            <Store className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-[17px] font-extrabold text-ink">{store.storeName}</h1>
            <p className="text-[12px] text-ink-mute">اختار منتجاتك وابعت الطلب، المتجر هيراجعه ويرد عليك.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href={session ? "/account/orders" : `/account/login?next=/s/${params.slug}`} className="text-[12.5px] font-semibold text-ink-soft hover:text-ink">
            {session ? "طلباتي" : "دخول العميل"}
          </Link>
        </div>
      </header>

      <form onSubmit={submit} className="mt-6 space-y-5" noValidate>
        <section aria-labelledby="products-title" className="surface p-4">
          <h2 id="products-title" className="flex items-center gap-2 text-[14px] font-extrabold text-ink">
            <ShoppingBag className="h-4 w-4 text-ink-mute" />
            المنتجات
          </h2>
          {config && config.qtyOffer.minQty > 0 ? (
            <p className="mt-2 rounded-lg bg-brand-50 px-3 py-2 text-[12.5px] font-semibold text-brand-800">
              اطلب {config.qtyOffer.minQty} قطع أو أكتر واحصل على خصم {config.qtyOffer.percent}%
            </p>
          ) : null}
          {store.products.length === 0 ? (
            <p className="mt-3 text-[13px] text-ink-mute">مفيش منتجات متاحة دلوقتي.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100">
              {store.products.map((product) => (
                <li key={product.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-bold text-ink">{product.name}</p>
                    <p className="text-[12.5px] text-ink-mute">{formatMoney(product.price, store.currency)}</p>
                  </div>
                  <div className="flex items-center gap-1.5" role="group" aria-label={`كمية ${product.name}`}>
                    <button type="button" onClick={() => change(product.id, -1)} aria-label="إنقاص" className="grid h-9 w-9 place-items-center rounded-lg ring-1 ring-slate-300 hover:bg-slate-50">
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-7 text-center text-[14px] font-bold tabular-nums" aria-live="polite">
                      {qty[product.id] ?? 0}
                    </span>
                    <button type="button" onClick={() => change(product.id, 1)} aria-label="زيادة" className="grid h-9 w-9 place-items-center rounded-lg bg-brand-600 text-white hover:bg-brand-700">
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="info-title" className="surface space-y-4 p-4">
          <h2 id="info-title" className="text-[14px] font-extrabold text-ink">
            بياناتك
          </h2>
          <div>
            <Label htmlFor="cname" required>
              الاسم
            </Label>
            <Input id="cname" autoComplete="name" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
            <FieldError>{errors.customerName}</FieldError>
          </div>
          <div>
            <Label htmlFor="cphone" required>
              رقم الموبايل
            </Label>
            <Input
              id="cphone"
              type="tel"
              dir="ltr"
              autoComplete="tel"
              value={form.customerPhone}
              onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
              onBlur={rememberVisitor}
            />
            <FieldError>{errors.customerPhone}</FieldError>
            <p className="mt-1 text-[11px] text-ink-mute">لو سبت الصفحة قبل ما تبعت الطلب، المتجر ممكن يتواصل معاك على الرقم ده.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="cgov" required>
                المحافظة
              </Label>
              <Select id="cgov" value={governorate} onChange={(e) => setGovernorate(e.target.value)}>
                <option value="">اختار المحافظة</option>
                {GOVERNORATES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
              <FieldError>{errors.governorate}</FieldError>
            </div>
            <div>
              <Label htmlFor="caddr" required>
                العنوان
              </Label>
              <Input id="caddr" autoComplete="street-address" value={form.customerAddress} onChange={(e) => setForm({ ...form, customerAddress: e.target.value })} />
              <FieldError>{errors.customerAddress}</FieldError>
            </div>
          </div>
          <div>
            <Label htmlFor="cnotes">ملاحظات</Label>
            <Textarea id="cnotes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            <FieldError>{errors.notes}</FieldError>
          </div>
          <div className="absolute -left-[9999px] h-0 w-0 overflow-hidden" aria-hidden="true">
            <label htmlFor="website">Website</label>
            <input id="website" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
          </div>
        </section>

        {config && (config.payOptions.length > 1 || transferDetail || cashNote) ? (
          <section aria-labelledby="pay-title" className="surface p-4">
            <h2 id="pay-title" className="text-[14px] font-extrabold text-ink">
              طريقة الدفع
            </h2>
            {config.payOptions.length > 1 ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-labelledby="pay-title">
                {config.payOptions.map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={activePayment === option}
                    onClick={() => setPayment(option)}
                    className={cn(
                      "rounded-xl px-3 py-2.5 text-[12.5px] font-bold ring-1 transition",
                      activePayment === option ? "bg-brand-50 text-brand-800 ring-brand-500" : "text-ink-soft ring-slate-300 hover:bg-slate-50",
                    )}
                  >
                    {PAY_LABEL[option]}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-[12.5px] font-bold text-ink">{PAY_LABEL[activePayment]}</p>
            )}
            {transferDetail ? (
              <p className="mt-3 text-[12.5px] leading-6 text-ink-soft">
                حوّل المبلغ على <span dir="ltr" className="font-bold text-ink">{transferDetail}</span> وابعت صورة التحويل للمتجر على واتساب بعد ما تبعت الطلب.
              </p>
            ) : null}
            {cashNote ? <p className="mt-3 text-[12.5px] leading-6 text-ink-soft">{cashNote}</p> : null}
          </section>
        ) : null}

        <section aria-labelledby="sum-title" className="surface p-4">
          <h2 id="sum-title" className="flex items-center gap-2 text-[14px] font-extrabold text-ink">
            <Truck className="h-4 w-4 text-ink-mute" />
            ملخص الطلب
          </h2>
          {config && config.freeAbove > 0 ? (
            <div className="mt-3">
              <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="التقدم نحو التوصيل المجاني">
                <Meter percent={progress} className="bg-brand-500" />
              </div>
              <p className="mt-1.5 text-[12px] text-ink-mute">
                {quote?.freeShipping
                  ? "التوصيل عليك مجاني"
                  : `باقي ${formatMoney(quote?.freeShippingGap ?? config.freeAbove, store.currency)} ويبقى التوصيل مجاني`}
              </p>
            </div>
          ) : null}
          {config?.hasCoupons ? (
            <div className="mt-4 flex gap-2">
              <Input
                aria-label="كود الخصم"
                dir="ltr"
                placeholder="كود الخصم"
                value={codeInput}
                maxLength={24}
                onChange={(e) => setCodeInput(e.target.value)}
              />
              <Button type="button" variant="outline" onClick={applyCode}>
                تطبيق
              </Button>
            </div>
          ) : null}
          {codeMessage ? (
            <p role="status" className={cn("mt-1.5 text-[12px]", quote && quote.couponState === "applied" ? "text-brand-700" : "text-rose-600")}>
              {codeMessage}
            </p>
          ) : null}
          <dl className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-[13px]">
            <Row label="المنتجات" value={formatMoney(quote?.subtotal ?? 0, store.currency)} />
            {quote && quote.discount > 0 ? <Row label="الخصم" value={`- ${formatMoney(quote.discount, store.currency)}`} tone="good" /> : null}
            <Row label="التوصيل" value={!governorate ? "بعد اختيار المحافظة" : quote?.shipping ? formatMoney(quote.shipping, store.currency) : "مجاني"} />
            <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-[14.5px] font-extrabold text-ink">
              <dt>الإجمالي</dt>
              <dd>{formatMoney(quote?.total ?? 0, store.currency)}</dd>
            </div>
          </dl>
        </section>

        <div role="alert" aria-live="assertive">
          <FieldError>{submitError}</FieldError>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={sending}>
          ابعت الطلب
        </Button>
        <p className="text-center text-[11.5px] leading-5 text-ink-mute">الطلب بيتبعت للمتجر للمراجعة، والأسعار والخصم بيتحسبوا من عند المتجر.</p>
      </form>

      <StoreReviews slug={store.slug} />

      {contactLink ? (
        <a
          href={contactLink}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="كلّم المتجر على واتساب"
          className="fixed bottom-5 left-5 z-40 flex items-center gap-2 rounded-full bg-[#1fa855] px-4 py-3 text-[13px] font-bold text-white shadow-lift hover:bg-[#188a45]"
        >
          <MessageCircle className="h-5 w-5" />
          <span className="hidden sm:inline">كلّم المتجر</span>
        </a>
      ) : null}
    </>,
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "good" }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-ink-mute">{label}</dt>
      <dd className={cn("font-semibold tabular-nums", tone === "good" ? "text-brand-700" : "text-ink")}>{value}</dd>
    </div>
  );
}

function emptyConfig(store: PublicStore) {
  const c = store.config!;
  return { defaultFee: c.defaultFee, fees: c.fees, freeAbove: c.freeAbove, qtyOffer: c.qtyOffer, coupons: [], payOptions: c.payOptions, transferHandle: c.transferHandle, payDetails: c.payDetails };
}
