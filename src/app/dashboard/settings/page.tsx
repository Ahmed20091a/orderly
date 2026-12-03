"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Save, Store } from "lucide-react";
import { NameFields, joinName, nameError, splitName } from "@/components/ui/name-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { FieldError, Input, Label, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { fieldErrors, sellerSettingsSchema } from "@/lib/validation";
import type { Session, Seller } from "@/lib/types";

export default function SettingsPage() {
  const api = useApi();
  const router = useRouter();
  const toast = useToast();
  const [seller, setSeller] = useState<Seller | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [form, setForm] = useState({
    storeName: "",
    firstName: "",
    lastName: "",
    phone: "",
    whatsapp: "",
    currency: "EGP",
    showContactOnTracking: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([api.getSeller(), api.getSession()]).then(([sellerResult, sessionValue]) => {
      if (!active) return;
      if (sellerResult.ok) {
        setSeller(sellerResult.data);
        setForm({
          storeName: sellerResult.data.storeName,
          firstName: splitName(sellerResult.data.ownerName).first,
          lastName: splitName(sellerResult.data.ownerName).last,
          phone: sellerResult.data.phone,
          whatsapp: sellerResult.data.whatsapp,
          currency: sellerResult.data.currency,
          showContactOnTracking: sellerResult.data.showContactOnTracking,
        });
      }
      setSession(sessionValue);
    });
    return () => {
      active = false;
    };
  }, [api]);

  function update(key: Exclude<keyof typeof form, "showContactOnTracking" | "firstName" | "lastName">) {
    return (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((prev) => ({ ...prev, [key]: event.target.value }));
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const nameIssue = nameError(form.firstName, form.lastName);
    const parsed = sellerSettingsSchema.safeParse({ ...form, ownerName: joinName(form.firstName, form.lastName) });
    if (nameIssue) {
      setErrors({ ownerName: nameIssue });
      return;
    }
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setSaving(true);
    const result = await api.updateSeller({ ...parsed.data, whatsapp: parsed.data.whatsapp ?? "" });
    setSaving(false);
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    setSeller(result.data);
    toast.push("تم حفظ بيانات المتجر", "success");
  }

  async function signOut() {
    await api.signOut();
    router.replace("/login");
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">الإعدادات</h1>
        <p className="mt-1 text-[13px] text-ink-mute">
          بيانات المتجر اللي بتظهر للعميل في صفحة الطلب.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <Store className="h-4 w-4 text-ink-mute" />
              بيانات المتجر
            </CardTitle>
            <CardDescription>اسم المتجر بيظهر في صفحة تتبع الطلب. رقم الواتساب بيظهر بس لو فعّلت الخيار تحت.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2" noValidate>
            <div className="sm:col-span-2">
              <Label htmlFor="storeName" required>
                اسم المتجر
              </Label>
              <Input id="storeName" value={form.storeName} onChange={update("storeName")} />
              <FieldError>{errors.storeName}</FieldError>
            </div>
            <div className="sm:col-span-2">
              <NameFields idPrefix="owner" first={form.firstName} last={form.lastName} onFirst={(v) => setForm((p) => ({ ...p, firstName: v }))} onLast={(v) => setForm((p) => ({ ...p, lastName: v }))} error={errors.ownerName} />
            </div>
            <div>
              <Label htmlFor="phone" required>
                رقم الموبايل
              </Label>
              <Input id="phone" dir="ltr" value={form.phone} onChange={update("phone")} />
              <FieldError>{errors.phone}</FieldError>
            </div>
            <div>
              <Label htmlFor="whatsapp">رقم الواتساب</Label>
              <Input
                id="whatsapp"
                dir="ltr"
                value={form.whatsapp}
                onChange={update("whatsapp")}
                placeholder="نفس رقم الموبايل لو فاضي"
              />
            </div>
            <div>
              <Label htmlFor="currency">العملة</Label>
              <Select id="currency" value={form.currency} onChange={update("currency")}>
                <option value="EGP">جنيه مصري (EGP)</option>
                <option value="SAR">ريال سعودي (SAR)</option>
                <option value="AED">درهم إماراتي (AED)</option>
                <option value="USD">دولار (USD)</option>
              </Select>
            </div>

            <div className="sm:col-span-2">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-sand-50 px-3 py-3">
                <input
                  id="showContactOnTracking"
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-brand-600"
                  checked={form.showContactOnTracking}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, showContactOnTracking: event.target.checked }))
                  }
                />
                <span>
                  <span className="block text-[13px] font-bold text-ink">
                    إظهار زر التواصل في صفحة التتبع
                  </span>
                  <span className="mt-0.5 block text-[11.5px] leading-5 text-ink-mute">
                    مقفول افتراضيًا. لو فعّلته، أي شخص معاه رابط الطلب هيشوف رقم الواتساب بتاعك.
                  </span>
                </span>
              </label>
            </div>

            <div className="flex justify-end sm:col-span-2">
              <Button type="submit" loading={saving}>
                <Save className="h-4 w-4" />
                حفظ التغييرات
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>الحساب</CardTitle>
            <CardDescription>بيانات الدخول المرتبطة بالمتجر.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center justify-between rounded-xl bg-sand-50 px-3 py-2.5">
            <span className="text-[12px] text-ink-mute">البريد الإلكتروني</span>
            <span className="text-[12.5px] font-semibold text-ink" dir="ltr">
              {session?.email ?? seller?.email ?? "—"}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-sand-50 px-3 py-2.5">
            <span className="text-[12px] text-ink-mute">حالة الحساب</span>
            <span className="text-[12.5px] font-semibold text-brand-700">
              {seller?.status === "suspended" ? "موقوف" : seller?.status === "pending" ? "قيد المراجعة" : "نشط"}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <a
              href="/forgot-password"
              className="text-[12.5px] font-semibold text-brand-700 hover:underline"
            >
              تغيير كلمة السر
            </a>
            <Button variant="outline" size="sm" onClick={signOut} className="text-rose-600">
              <LogOut className="h-4 w-4" />
              تسجيل الخروج
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
