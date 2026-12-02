"use client";

import { FREE_PLAN_MAX, FREE_PLAN_MIN } from "@/lib/limits";
import { useEffect, useState } from "react";
import { Save, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldError, Input, Label } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { fieldErrors, platformSettingsSchema } from "@/lib/validation";
import type { PlatformSettings } from "@/lib/types";

export default function AdminSettingsPage() {
  const api = useApi();
  const toast = useToast();
  const [form, setForm] = useState<PlatformSettings>({
    platformName: "Orderly",
    freePlanMonthlyOrders: 50,
    supportWhatsapp: "",
    maintenanceMode: false,
    supportAgentName: "",
    supportWelcome: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.adminStats().then((result) => {
      if (!result.ok) toast.push(result.error, "error");
      setLoading(false);
    });
    // settings are read through the seller-facing action (same public row)
    api.getPlatformSettings().then((settings) => setForm(settings));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const parsed = platformSettingsSchema.safeParse(form);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setSaving(true);
    const result = await api.adminUpdateSettings(parsed.data);
    setSaving(false);
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    setForm(result.data);
    toast.push("تم حفظ إعدادات المنصة", "success");
  }

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">إعدادات المنصة</h1>
        <p className="mt-1 text-[13px] text-ink-mute">
          القيم دي بتطبق على كل البائعين، والتغييرات بتتسجل في سجل العمليات.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-ink-mute" />
              الحدود والبيانات العامة
            </CardTitle>
            <CardDescription>حد الطلبات الشهري للخطة المجانية.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2" noValidate>
            <div className="sm:col-span-2">
              <Label htmlFor="platformName" required>
                اسم المنصة
              </Label>
              <Input
                id="platformName"
                value={form.platformName}
                onChange={(event) => setForm({ ...form, platformName: event.target.value })}
                disabled={loading}
              />
              <FieldError>{errors.platformName}</FieldError>
            </div>
            <div>
              <Label htmlFor="freePlanMonthlyOrders" required hint="طلب / شهر">
                حد الخطة المجانية
              </Label>
              <Input
                id="freePlanMonthlyOrders"
                type="number"
                min={FREE_PLAN_MIN}
                max={FREE_PLAN_MAX}
                step={1}
                value={form.freePlanMonthlyOrders}
                onChange={(event) =>
                  setForm({ ...form, freePlanMonthlyOrders: Number(event.target.value) })
                }
                disabled={loading}
              />
              <FieldError>{errors.freePlanMonthlyOrders}</FieldError>
            </div>
            <div>
              <Label htmlFor="supportWhatsapp">رقم دعم المنصة</Label>
              <Input
                id="supportWhatsapp"
                dir="ltr"
                value={form.supportWhatsapp}
                onChange={(event) => setForm({ ...form, supportWhatsapp: event.target.value })}
                placeholder="201556495326"
                disabled={loading}
              />
              <FieldError>{errors.supportWhatsapp}</FieldError>
            </div>
            <div>
              <Label htmlFor="supportAgentName">اسم موظف الدعم في الشات</Label>
              <Input
                id="supportAgentName"
                value={form.supportAgentName ?? ""}
                onChange={(event) => setForm({ ...form, supportAgentName: event.target.value })}
                placeholder="سيبه فاضي لأسماء عشوائية"
                maxLength={30}
                disabled={loading}
              />
              <FieldError>{errors.supportAgentName}</FieldError>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="supportWelcome">رسالة الترحيب في الدعم</Label>
              <Input
                id="supportWelcome"
                value={form.supportWelcome ?? ""}
                onChange={(event) => setForm({ ...form, supportWelcome: event.target.value })}
                placeholder="سيبه فاضي للترحيب الافتراضي"
                maxLength={300}
                disabled={loading}
              />
              <FieldError>{errors.supportWelcome}</FieldError>
            </div>
            <label className="flex items-start gap-2 rounded-xl bg-sand-50 p-3 sm:col-span-2">
              <input
                type="checkbox"
                checked={form.maintenanceMode}
                onChange={(event) => setForm({ ...form, maintenanceMode: event.target.checked })}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span className="text-[12.5px] leading-5 text-ink-soft">
                وضع الصيانة
                <span className="block text-[11px] text-ink-mute">
                  لما يتفعل، تسجيل الطلبات الجديدة بيتوقف مؤقتًا (الصفحات القديمة تفضل شغالة).
                </span>
              </span>
            </label>

            <div className="flex justify-end sm:col-span-2">
              <Button type="submit" loading={saving} disabled={loading}>
                <Save className="h-4 w-4" />
                حفظ الإعدادات
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
