"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FieldError, Input, Label } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { arDigits } from "@/lib/pricing";
import { fieldErrors, storeSettingsSchema } from "@/lib/validation";

export default function StorePage() {
  const api = useApi();
  const toast = useToast();
  const [slug, setSlug] = useState("");
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<{ slug: string | null; open: boolean }>({
    slug: null,
    open: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const settings = await api.getStoreSettings();
    if (settings.ok) {
      setSaved(settings.data);
      setSlug(settings.data.slug ?? "");
      setOpen(settings.data.open);
    }
  }, [api]);

  useEffect(() => {
    setOrigin(window.location.origin);
    load();
  }, [load]);

  async function saveStore(event: React.FormEvent) {
    event.preventDefault();
    const parsed = storeSettingsSchema.safeParse({ slug, open });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setSaving(true);
    let result;
    try {
      result = await api.setStore(parsed.data);
    } catch {
      setSaving(false);
      setErrors({ slug: "حصل خطأ في الاتصال. حدّث الصفحة وحاول تاني." });
      return;
    }
    setSaving(false);
    if (!result.ok) {
      setErrors({ slug: result.error });
      return;
    }
    setSaved(result.data);
    setSlug(result.data.slug ?? "");
    toast.push("تم حفظ إعدادات المتجر", "success");
  }

  const link = saved.slug ? `${origin}/s/${saved.slug}` : "";

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">المتجر</h1>
        <p className="mt-1 text-[13px] text-ink-mute">
          صفحة عامة للعميل يختار منها المنتجات ويبعت طلبه. الطلب بيوصلك هنا وانت
          تقبله أو ترفضه.
        </p>
      </div>
      <Card>
        <CardContent className="flex items-center justify-between gap-3 py-4">
          <p className="text-[13px] text-ink-soft">إدارة المنتجات (إضافة وتعديل وحذف) بقت في صفحة لوحدها.</p>
          <a href="/dashboard/products" className="shrink-0">
            <Button type="button" variant="outline">صفحة المنتجات</Button>
          </a>
        </CardContent>
      </Card>


      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <Store className="h-4 w-4 text-ink-mute" />
              رابط المتجر
            </CardTitle>
            <CardDescription>
              المتجر مقفول لحد ما تفتحه. الأسعار بتتاخد من منتجاتك مش من العميل.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={saveStore} className="space-y-4" noValidate>
            <div>
              <Label htmlFor="slug" required>
                اسم الرابط
              </Label>
              <div className="flex items-center gap-2" dir="ltr">
                <span className="text-[13px] text-ink-mute">
                  {origin ? `${origin.replace(/^https?:\/\//, "")}/s/` : "/s/"}
                </span>
                <Input
                  id="slug"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="my-store"
                  autoComplete="off"
                />
              </div>
              <FieldError>{errors.slug}</FieldError>
            </div>
            <label className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              <input
                type="checkbox"
                checked={open}
                onChange={(e) => setOpen(e.target.checked)}
                className="h-4 w-4 accent-brand-600"
              />
              المتجر مفتوح لاستقبال الطلبات
            </label>
            <Button type="submit" loading={saving}>
              حفظ
            </Button>
          </form>
          {link && saved.open ? (
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-brand-50 p-3 text-[12.5px]">
              <span dir="ltr" className="font-semibold text-brand-800">
                {link}
              </span>
              <Button
                size="sm"
                variant="outline"
                type="button"
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(link)
                    .then(() => toast.push("تم نسخ الرابط", "success"))
                }
              >
                <Copy className="h-3.5 w-3.5" />
                نسخ
              </Button>
              <a
                href={`/s/${saved.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-brand-700"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                فتح الصفحة
              </a>
            </div>
          ) : null}
        </CardContent>
      </Card>

    </div>
  );
}
