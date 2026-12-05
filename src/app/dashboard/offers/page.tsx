"use client";

import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { arDigits, cleanTransferDetail, DEFAULT_STORE_CONFIG, GOVERNORATES, normalizeCode, validatePayRules, type Coupon, type PayOption, type StoreConfig } from "@/lib/pricing";

const PAY: { key: PayOption; label: string }[] = [
  { key: "cash", label: "الدفع عند الاستلام" },
  { key: "instapay", label: "تحويل إنستاباي" },
  { key: "vodafone_cash", label: "تحويل فودافون كاش" },
];

export default function OffersPage() {
  const api = useApi();
  const toast = useToast();
  const [config, setConfig] = useState<StoreConfig>(DEFAULT_STORE_CONFIG);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [coupon, setCoupon] = useState({ code: "", kind: "percent" as Coupon["kind"], value: "", minSubtotal: "", maxUses: "", perPhone: "", expiresAt: "" });
  const [feeGov, setFeeGov] = useState("");
  const [feeValue, setFeeValue] = useState("");

  useEffect(() => {
    api.getStoreConfig().then((r) => {
      if (r.ok) setConfig(r.data);
      else setError(r.error);
      setLoaded(true);
    });
  }, [api]);

  async function save(next: StoreConfig) {
    setSaving(true);
    const r = await api.saveStoreConfig(next);
    setSaving(false);
    if (!r.ok) {
      toast.push(r.error, "error");
      return;
    }
    setConfig(r.data);
    toast.push("تم الحفظ", "success");
  }

  function addCoupon() {
    const code = normalizeCode(coupon.code);
    const value = Number(arDigits(coupon.value));
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) return toast.push("الكود 3 إلى 20 حرف إنجليزي أو رقم، بدون مسافات", "error");
    if (coupon.value.trim() === "" || Number.isNaN(value)) return toast.push("اكتب قيمة الخصم بالأرقام", "error");
    if (!(value > 0)) return toast.push("قيمة الخصم لازم تكون أكبر من صفر", "error");
    if (coupon.kind === "percent" && value > 90) return toast.push("النسبة بحد أقصى 90%", "error");
    if (config.coupons.some((c) => c.code === code)) return toast.push("الكود موجود بالفعل", "error");
    void save({ ...config, coupons: [...config.coupons, { code, kind: coupon.kind, value, minSubtotal: Number(arDigits(coupon.minSubtotal)) || 0, active: true, maxUses: Math.max(0, Math.trunc(Number(arDigits(coupon.maxUses)) || 0)), perPhone: Math.max(0, Math.trunc(Number(arDigits(coupon.perPhone)) || 0)), expiresAt: coupon.expiresAt }] });
    setCoupon({ code: "", kind: "percent", value: "", minSubtotal: "", maxUses: "", perPhone: "", expiresAt: "" });
  }

  if (!loaded) return <PageSkeleton />;
  if (error) {
    return (
      <div className="mx-auto max-w-3xl">
        <p className="surface p-6 text-[13px] text-ink-mute">{error}</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">الشحن والعروض</h1>
        <p className="mt-1 text-[13px] text-ink-mute">سعر التوصيل لكل محافظة، التوصيل المجاني، الخصومات وطرق الدفع اللي بتظهر في صفحة متجرك.</p>
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>سعر التوصيل</CardTitle>
            <CardDescription>السعر الأساسي بيتطبق على أي محافظة ملهاش سعر خاص.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="deffee">السعر الأساسي</Label>
              <Input id="deffee" type="text" inputMode="decimal" dir="ltr" value={config.defaultFee} onChange={(e) => setConfig({ ...config, defaultFee: Number(arDigits(e.target.value)) || 0 })} />
            </div>
            <div>
              <Label htmlFor="freeabove" hint="اكتب 0 لإلغائه">
                توصيل مجاني لو الطلب وصل
              </Label>
              <Input id="freeabove" type="text" inputMode="decimal" dir="ltr" value={config.freeAbove} onChange={(e) => setConfig({ ...config, freeAbove: Number(arDigits(e.target.value)) || 0 })} />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[160px] flex-1">
              <Label htmlFor="fgov">محافظة بسعر خاص</Label>
              <Select id="fgov" value={feeGov} onChange={(e) => setFeeGov(e.target.value)}>
                <option value="">اختار</option>
                {GOVERNORATES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
            </div>
            <div className="w-28">
              <Label htmlFor="fval">السعر</Label>
              <Input id="fval" type="text" inputMode="decimal" dir="ltr" value={feeValue} onChange={(e) => setFeeValue(arDigits(e.target.value))} />
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!feeGov || feeValue === "") return;
                setConfig({ ...config, fees: { ...config.fees, [feeGov]: Number(feeValue) } });
                setFeeGov("");
                setFeeValue("");
              }}
            >
              <Plus className="h-4 w-4" />
              إضافة
            </Button>
          </div>
          {Object.keys(config.fees).length > 0 ? (
            <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
              {Object.entries(config.fees).map(([gov, fee]) => (
                <li key={gov} className="flex items-center justify-between px-4 py-2.5 text-[13px]">
                  <span className="font-semibold text-ink">{gov}</span>
                  <span className="flex items-center gap-3">
                    <span className="tabular-nums text-ink-soft">{fee} ج.م</span>
                    <button
                      type="button"
                      aria-label={`حذف سعر ${gov}`}
                      onClick={() => {
                        const fees = { ...config.fees };
                        delete fees[gov];
                        setConfig({ ...config, fees });
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-rose-600" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>خصم الكمية</CardTitle>
            <CardDescription>مثال: اشتري 3 قطع أو أكتر واخد خصم 10%. اكتب 0 لإلغائه.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="qmin">عدد القطع</Label>
            <Input id="qmin" type="text" inputMode="numeric" dir="ltr" value={config.qtyOffer.minQty} onChange={(e) => setConfig({ ...config, qtyOffer: { ...config.qtyOffer, minQty: Number(arDigits(e.target.value)) || 0 } })} />
          </div>
          <div>
            <Label htmlFor="qpct">نسبة الخصم %</Label>
            <Input id="qpct" type="text" inputMode="numeric" dir="ltr" value={config.qtyOffer.percent} onChange={(e) => setConfig({ ...config, qtyOffer: { ...config.qtyOffer, percent: Number(arDigits(e.target.value)) || 0 } })} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>طرق الدفع</CardTitle>
            <CardDescription>اختار الطرق اللي تظهر لعملائك — لازم طريقة واحدة على الأقل تفضل شغالة. التحويل بيتأكد يدويًا من عندك. البوابات الإلكترونية من صفحة بوابات الدفع.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {PAY.map((opt) => {
            const on = config.payOptions.includes(opt.key);
            return (
              <div key={opt.key}>
                <label className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-brand-600"
                    checked={on}
                    onChange={(e) => {
                      if (!e.target.checked && config.payOptions.filter((o) => o !== opt.key).length === 0) {
                        e.currentTarget.checked = true;
                        toast.push("لازم طريقة دفع واحدة على الأقل تفضل شغالة", "error");
                        return;
                      }
                      setConfig({
                        ...config,
                        payOptions: e.target.checked ? [...config.payOptions, opt.key] : config.payOptions.filter((o) => o !== opt.key),
                      });
                    }}
                  />
                  {opt.label}
                </label>
                {on && opt.key === "instapay" ? (
                  <div className="mt-2 ms-6">
                    <Label htmlFor="instapayHandle" hint="العنوان أو اللينك اللي العميل يحوّل عليه">
                      عنوان إنستاباي
                    </Label>
                    <Input id="instapayHandle" dir="ltr" maxLength={120} value={config.payDetails.instapay} onChange={(e) => setConfig({ ...config, payDetails: { ...config.payDetails, instapay: e.target.value } })} />
                  </div>
                ) : null}
                {on && opt.key === "cash" ? (
                  <div className="mt-2 ms-6">
                    <Label htmlFor="cashNote" hint="ملاحظة اختيارية تظهر للعميل مع الدفع عند الاستلام">
                      ملاحظة الكاش
                    </Label>
                    <Input id="cashNote" maxLength={120} value={config.payDetails.cash} onChange={(e) => setConfig({ ...config, payDetails: { ...config.payDetails, cash: e.target.value } })} />
                  </div>
                ) : null}
                {on && opt.key === "vodafone_cash" ? (
                  <div className="mt-2 ms-6">
                    <Label htmlFor="vodafoneNumber" hint="رقم المحفظة اللي العميل يحوّل عليها (11 رقم يبدأ بـ 01)">
                      رقم فودافون كاش
                    </Label>
                    <Input id="vodafoneNumber" dir="ltr" inputMode="numeric" maxLength={11} value={config.payDetails.vodafone_cash} onChange={(e) => setConfig({ ...config, payDetails: { ...config.payDetails, vodafone_cash: arDigits(e.target.value) } })} />
                  </div>
                ) : null}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Button
        type="button"
        loading={saving}
        onClick={() => {
          const bad = validatePayRules({ ...config, payDetails: { ...config.payDetails, instapay: cleanTransferDetail(config.payDetails.instapay, "instapay"), vodafone_cash: cleanTransferDetail(config.payDetails.vodafone_cash, "vodafone_cash") } });
          if (bad) return toast.push(bad, "error");
          void save(config);
        }}
      >
        حفظ الإعدادات
      </Button>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>أكواد الخصم</CardTitle>
            <CardDescription>الأكواد مبتظهرش للعميل، بيكتبها هو والمتجر بيتحقق منها.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* items-end keeps the inputs on one line even when a label hint wraps to two lines */}
          <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <Label htmlFor="ccode">الكود</Label>
              <Input id="ccode" dir="ltr" maxLength={20} value={coupon.code} onChange={(e) => setCoupon({ ...coupon, code: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="ckind">النوع</Label>
              <Select id="ckind" value={coupon.kind} onChange={(e) => setCoupon({ ...coupon, kind: e.target.value as Coupon["kind"] })}>
                <option value="percent">نسبة %</option>
                <option value="fixed">مبلغ ثابت</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="cval" hint={coupon.kind === "percent" ? "نسبة من قيمة الطلب، بحد أقصى 90" : "مبلغ ثابت بالجنيه"}>
                {coupon.kind === "percent" ? "النسبة %" : "المبلغ"}
              </Label>
              <Input id="cval" type="text" inputMode="decimal" dir="ltr" value={coupon.value} onChange={(e) => setCoupon({ ...coupon, value: arDigits(e.target.value) })} />
            </div>
            <div>
              <Label htmlFor="cmin">أقل طلب</Label>
              <Input id="cmin" type="text" inputMode="decimal" dir="ltr" value={coupon.minSubtotal} onChange={(e) => setCoupon({ ...coupon, minSubtotal: arDigits(e.target.value) })} />
            </div>
            <div>
              <Label htmlFor="cmax">عدد الاستخدامات</Label>
              <Input id="cmax" type="text" inputMode="numeric" dir="ltr" placeholder="بلا حد" value={coupon.maxUses} onChange={(e) => setCoupon({ ...coupon, maxUses: arDigits(e.target.value) })} />
            </div>
            <div>
              <Label htmlFor="cper">مرات لكل عميل</Label>
              <Input id="cper" type="text" inputMode="numeric" dir="ltr" placeholder="بلا حد" value={coupon.perPhone} onChange={(e) => setCoupon({ ...coupon, perPhone: arDigits(e.target.value) })} />
            </div>
            <div>
              <Label htmlFor="cexp">آخر يوم</Label>
              <Input id="cexp" type="date" dir="ltr" value={coupon.expiresAt} onChange={(e) => setCoupon({ ...coupon, expiresAt: e.target.value })} />
            </div>
            <div className="flex items-end">
              <Button type="button" onClick={addCoupon}>
                <Plus className="h-4 w-4" />
                إضافة
              </Button>
            </div>
          </div>
          {config.coupons.length === 0 ? (
            <p className="rounded-xl bg-sand-50 p-4 text-center text-[13px] text-ink-mute">مفيش أكواد لسه.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
              {config.coupons.map((c) => (
                <li key={c.code} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[13px]">
                  <div>
                    <span dir="ltr" className="font-bold text-ink">{c.code}</span>
                    <span className="mr-3 text-ink-mute">
                      {c.kind === "percent" ? `${c.value}%` : `${c.value} ج.م`}
                      {c.minSubtotal > 0 ? ` · من ${c.minSubtotal} ج.م` : ""}
                      {c.maxUses > 0 ? ` · ${c.maxUses} استخدام` : ""}
                      {c.perPhone > 0 ? ` · ${c.perPhone} لكل عميل` : ""}
                      {c.expiresAt ? ` · لحد ${c.expiresAt}` : ""}
                      {c.active ? "" : " · موقوف"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" type="button" disabled={saving} onClick={() => save({ ...config, coupons: config.coupons.map((x) => (x.code === c.code ? { ...x, active: !x.active } : x)) })}>
                      {c.active ? "إيقاف" : "تفعيل"}
                    </Button>
                    <Button size="sm" variant="ghost" type="button" aria-label={`حذف ${c.code}`} disabled={saving} onClick={() => save({ ...config, coupons: config.coupons.filter((x) => x.code !== c.code) })}>
                      <Trash2 className="h-4 w-4 text-rose-600" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
