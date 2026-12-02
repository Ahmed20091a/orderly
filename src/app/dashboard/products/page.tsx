"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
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
import { fieldErrors, productSchema } from "@/lib/validation";
import { formatMoney } from "@/lib/utils";
import type { Product } from "@/lib/types";

export default function ProductsPage() {
  const api = useApi();
  const toast = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [confirmProduct, setConfirmProduct] = useState<Product | null>(null);
  const [draft, setDraft] = useState({
    id: "",
    name: "",
    price: "",
    cost: "",
    active: true,
  });
  const [productErrors, setProductErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const list = await api.listProducts();
    if (list.ok) setProducts(list.data);
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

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
    let result;
    try {
      result = await api.saveProduct(parsed.data);
    } catch {
      setProductErrors({ name: "حصل خطأ في الاتصال. حدّث الصفحة وحاول تاني." });
      return;
    }
    if (!result.ok) {
      setProductErrors({ name: result.error });
      return;
    }
    setDraft({ id: "", name: "", price: "", cost: "", active: true });
    toast.push("تم حفظ المنتج", "success");
    load();
  }

  async function remove(id: string) {
    let result;
    try {
      result = await api.deleteProduct(id);
    } catch {
      toast.push("حصل خطأ في الاتصال. حدّث الصفحة وحاول تاني.", "error");
      return;
    }
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    setConfirmProduct(null);
    toast.push("تم حذف المنتج", "success");
    load();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-ink">المنتجات</h1>
        <p className="mt-1 text-[13px] text-ink-mute">
          إدارة منتجات متجرك: إضافة وتعديل وحذف. المنتجات النشطة بس هي اللي بتظهر في صفحة المتجر.
        </p>
      </div>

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
