"use client";

import { PageSkeleton } from "@/components/dashboard/page-skeleton";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { DEFAULT_STORE_CONFIG, GOVERNORATES, normalizeCode, type Coupon, type PayOption, type StoreConfig } from "@/lib/pricing";

const arDigits = (value: string) => value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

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
              <Input id="deffee" type="number" min="0" dir="ltr" value={config.defaultFee} onChange={(e) => setConfig({ ...config, defaultFee: Number(e.target.value) })} />
            </div>
            <div>
              <Label htmlFor="freeabove" hint="اكتب 0 لإلغائه">
                توصيل مجاني لو الطلب وصل
              </Label>
              <Input id="freeabove" type="number" min="0" dir="ltr" value={config.freeAbove} onChange={(e) => setConfig({ ...config, freeAbove: Number(e.target.value) })} />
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
              <Input id="fval" type="number" min="0" dir="ltr" value={feeValue} onChange={(e) => setFeeValue(e.target.value)} />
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
            <Input id="qmin" type="number" min="0" dir="ltr" value={config.qtyOffer.minQty} onChange={(e) => setConfig({ ...config, qtyOffer: { ...config.qtyOffer, minQty: Number(arDigits(e.target.value)) } })} />
          </div>
          <div>
            <Label htmlFor="qpct">نسبة الخصم %</Label>
            <Input id="qpct" type="number" min="0" max="50" dir="ltr" value={config.qtyOffer.percent} onChange={(e) => setConfig({ ...config, qtyOffer: { ...config.qtyOffer, percent: Number(arDigits(e.target.value)) } })} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>طرق الدفع</CardTitle>
            <CardDescription>الدفع عند الاستلام شغال دايمًا. التحويل بيتأكد يدويًا من عندك. البوابات الإلكترونية من صفحة بوابات الدفع.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {PAY.map((opt) => (
            <label key={opt.key} className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              <input
                type="checkbox"
                className="h-4 w-4 accent-brand-600"
                disabled={opt.key === "cash"}
                checked={config.payOptions.includes(opt.key)}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    payOptions: e.target.checked ? [...config.payOptions, opt.key] : config.payOptions.filter((o) => o !== opt.key),
                  })
                }
              />
              {opt.label}
            </label>
          ))}
          <div>
            <Label htmlFor="handle" hint="رقم أو عنوان إنستاباي / المحفظة اللي العميل يحوّل عليه">
              بيانات التحويل
            </Label>
            <Input id="handle" dir="ltr" maxLength={40} value={config.transferHandle} onChange={(e) => setConfig({ ...config, transferHandle: e.target.value })} />
          </div>
        </CardContent>
      </Card>

      <Button type="button" loading={saving} onClick={() => save(config)}>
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
          <div className="grid gap-3 sm:grid-cols-[1fr_130px_110px_130px_auto]">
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
              <Input id="cval" type="number" min="0" dir="ltr" value={coupon.value} onChange={(e) => setCoupon({ ...coupon, value: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="cmin">أقل طلب</Label>
              <Input id="cmin" type="number" min="0" dir="ltr" value={coupon.minSubtotal} onChange={(e) => setCoupon({ ...coupon, minSubtotal: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="cmax">عدد الاستخدامات</Label>
              <Input id="cmax" type="number" min="0" dir="ltr" placeholder="بلا حد" value={coupon.maxUses} onChange={(e) => setCoupon({ ...coupon, maxUses: e.target.value })} />
            </div>
            <div>
              <Label htmlFor="cper">مرات لكل عميل</Label>
              <Input id="cper" type="number" min="0" dir="ltr" placeholder="بلا حد" value={coupon.perPhone} onChange={(e) => setCoupon({ ...coupon, perPhone: e.target.value })} />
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
                    <Button size="sm" variant="ghost" type="button" onClick={() => save({ ...config, coupons: config.coupons.map((x) => (x.code === c.code ? { ...x, active: !x.active } : x)) })}>
                      {c.active ? "إيقاف" : "تفعيل"}
                    </Button>
                    <Button size="sm" variant="ghost" type="button" aria-label={`حذف ${c.code}`} onClick={() => save({ ...config, coupons: config.coupons.filter((x) => x.code !== c.code) })}>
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
