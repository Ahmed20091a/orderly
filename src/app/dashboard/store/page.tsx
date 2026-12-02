"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink, Pencil, Plus, Store, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FieldError, Input, Label } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { arDigits } from "@/lib/pricing";
import {
  fieldErrors,
  productSchema,
  storeSettingsSchema,
} from "@/lib/validation";
import { formatMoney } from "@/lib/utils";
import type { Product } from "@/lib/types";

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
  const [products, setProducts] = useState<Product[]>([]);
  const [confirmProduct, setConfirmProduct] = useState<Product | null>(null);
  const [draft, setDraft] = useState({
    id: "",
    name: "",
    price: "",
    cost: "",
    active: true,
  });
  const [productErrors, setProductErrors] = useState<Record<string, string>>(
    {},
  );
  const [origin, setOrigin] = useState("");

  const load = useCallback(async () => {
    const [settings, list] = await Promise.all([
      api.getStoreSettings(),
      api.listProducts(),
    ]);
    if (settings.ok) {
      setSaved(settings.data);
      setSlug(settings.data.slug ?? "");
      setOpen(settings.data.open);
    }
    if (list.ok) setProducts(list.data);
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
    const result = await api.setStore(parsed.data);
    setSaving(false);
    if (!result.ok) {
      setErrors({ slug: result.error });
      return;
    }
    setSaved(result.data);
    setSlug(result.data.slug ?? "");
    toast.push("تم حفظ إعدادات المتجر", "success");
  }

  async function saveProduct(event: React.FormEvent) {
    event.preventDefault();
    const parsed = productSchema.safeParse({
      id: draft.id || undefined,
      name: draft.name,
      price: Number(draft.price),
      cost: draft.cost === "" ? undefined : Number(draft.cost),
      active: draft.active,
    });
    if (!parsed.success) {
      setProductErrors(fieldErrors(parsed.error));
      return;
    }
    setProductErrors({});
    const result = await api.saveProduct(parsed.data);
    if (!result.ok) {
      setProductErrors({ name: result.error });
      return;
    }
    setDraft({ id: "", name: "", price: "", cost: "", active: true });
    toast.push("تم حفظ المنتج", "success");
    load();
  }

  async function remove(id: string) {
    const result = await api.deleteProduct(id);
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    setConfirmProduct(null);
    toast.push("تم حذف المنتج", "success");
    load();
  }

  const link = saved.slug ? `${origin}/s/${saved.slug}` : "";

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">المتجر والمنتجات</h1>
        <p className="mt-1 text-[13px] text-ink-mute">
          صفحة عامة للعميل يختار منها المنتجات ويبعت طلبه. الطلب بيوصلك هنا وانت
          تقبله أو ترفضه.
        </p>
      </div>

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

      <span id="products" className="block scroll-mt-24" aria-hidden />
      <Card>
        <CardHeader>
          <div>
            <CardTitle>المنتجات ({products.length}/100)</CardTitle>
            <CardDescription>
              المنتجات النشطة بس هي اللي بتظهر في صفحة المتجر.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={saveProduct}
            className="grid items-start gap-x-3 gap-y-3 sm:grid-cols-[1fr_130px_130px_auto]"
            noValidate
          >
            <div>
              <Label htmlFor="pname" required>
                اسم المنتج
              </Label>
              <Input
                id="pname"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
              <FieldError>{productErrors.name}</FieldError>
            </div>
            <div>
              <Label htmlFor="pprice" required>
                السعر
              </Label>
              <Input
                id="pprice"
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={draft.price}
                onChange={(e) => setDraft({ ...draft, price: arDigits(e.target.value) })}
              />
              <FieldError>{productErrors.price}</FieldError>
            </div>
            <div>
              <Label htmlFor="pcost">التكلفة</Label>
              <Input
                id="pcost"
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={draft.cost}
                onChange={(e) => setDraft({ ...draft, cost: arDigits(e.target.value) })}
              />
              <FieldError>{productErrors.cost}</FieldError>
            </div>
            <div>
              <span
                aria-hidden
                className="invisible mb-1.5 hidden text-[13px] font-semibold sm:flex"
              >
                .
              </span>
              <div className="flex gap-2">
                <Button type="submit" className="w-full sm:w-auto">
                  {draft.id ? (
                    <Pencil className="h-4 w-4" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  {draft.id ? "تحديث" : "إضافة"}
                </Button>
                {draft.id ? (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() =>
                      setDraft({
                        id: "",
                        name: "",
                        price: "",
                        cost: "",
                        active: true,
                      })
                    }
                  >
                    إلغاء
                  </Button>
                ) : null}
              </div>
            </div>
            <p className="text-[12px] leading-5 text-ink-mute sm:col-span-4">
              التكلفة للأرباح بس، العميل مش بيشوفها.
            </p>
            <label className="flex min-h-9 items-center gap-2 text-[12.5px] text-ink-soft sm:col-span-4">
              <input
                type="checkbox"
                checked={draft.active}
                onChange={(e) =>
                  setDraft({ ...draft, active: e.target.checked })
                }
                className="h-4 w-4 accent-brand-600"
              />
              نشط (يظهر للعميل)
            </label>
          </form>

          {products.length === 0 ? (
            <p className="rounded-xl bg-sand-50 p-4 text-center text-[13px] text-ink-mute">
              لسه مفيش منتجات. ضيف أول منتج.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
              {products.map((product) => (
                <li
                  key={product.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-bold text-ink">
                      {product.name}
                    </p>
                    <p className="text-[12px] text-ink-mute">
                      {formatMoney(product.price, "EGP")} ·{" "}
                      {product.active ? "نشط" : "مخفي"}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      type="button"
                      aria-label={`تعديل ${product.name}`}
                      onClick={() =>
                        setDraft({
                          id: product.id,
                          name: product.name,
                          price: String(product.price),
                          cost:
                            product.cost === undefined
                              ? ""
                              : String(product.cost),
                          active: product.active,
                        })
                      }
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      type="button"
                      aria-label={`حذف ${product.name}`}
                      onClick={() => setConfirmProduct(product)}
                    >
                      <Trash2 className="h-4 w-4 text-rose-600" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Modal
        open={confirmProduct !== null}
        onClose={() => setConfirmProduct(null)}
        title="حذف المنتج"
        description={`هيتحذف "${confirmProduct?.name ?? ""}" نهائيًا ومش هيظهر في صفحة متجرك. الطلبات السابقة بتحتفظ ببياناتها. مش ممكن التراجع.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmProduct(null)}>
              إلغاء
            </Button>
            <Button
              variant="danger"
              onClick={() => confirmProduct && remove(confirmProduct.id)}
            >
              حذف نهائي
            </Button>
          </>
        }
      />
    </div>
  );
}
