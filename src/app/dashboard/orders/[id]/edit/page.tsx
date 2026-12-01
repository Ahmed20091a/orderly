"use client";

import { uiTotal } from "@/lib/limits";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldError, Input, Label, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { arDigits } from "@/lib/pricing";
import { fieldErrors, orderInputSchema } from "@/lib/validation";
import { CHANNEL_LABEL, PAYMENT_METHOD_LABEL, formatMoney } from "@/lib/utils";
import type { OrderFormInput } from "@/lib/validation";

export default function EditOrderPage() {
  const api = useApi();
  const router = useRouter();
  const toast = useToast();
  const params = useParams<{ id: string }>();
  const [form, setForm] = useState<OrderFormInput | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getOrder(params.id).then((result) => {
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      const order = result.data;
      setForm({
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        customerAddress: order.customerAddress ?? "",
        channel: order.channel,
        notes: order.notes ?? "",
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        deliveryStatus: order.deliveryStatus,
        items: order.items.map((item) => ({
          name: item.name,
          quantity: item.quantity,
          price: item.price,
        })),
      });
    });
  }, [api, params.id]);

  if (!form) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        {serverError ? (
          <div className="surface p-6 text-center text-[13px] font-semibold text-rose-600">
            {serverError}
          </div>
        ) : (
          <div className="h-64 animate-pulse rounded-2xl bg-white" />
        )}
      </div>
    );
  }

  const total = uiTotal(form.items);

  function setItem(index: number, key: "name" | "quantity" | "price", value: string) {
    setForm((prev) => {
      if (!prev) return prev;
      const items = prev.items.map((item, position) =>
        position === index
          ? { ...item, [key]: key === "name" ? value : Number(value) }
          : item,
      );
      return { ...prev, items };
    });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const parsed = orderInputSchema.safeParse(form);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setSaving(true);
    const result = await api.updateOrderDetails(params.id, parsed.data);
    setSaving(false);
    if (!result.ok) {
      setServerError(result.error);
      toast.push(result.error, "error");
      return;
    }
    toast.push("تم تحديث الطلب", "success");
    router.push(`/dashboard/orders/${params.id}`);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center gap-3">
        <Link
          href={`/dashboard/orders/${params.id}`}
          className="grid h-9 w-9 place-items-center rounded-xl bg-white text-ink-soft ring-1 ring-inset ring-slate-200"
          aria-label="رجوع"
        >
          <ArrowRight className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-xl font-extrabold text-ink">تعديل الطلب</h1>
          <p className="mt-0.5 text-[12.5px] text-ink-mute">
            تعديل بيانات العميل والأصناف. حالة الطلب بتتغير من صفحة الطلب.
          </p>
        </div>
      </div>

      <form onSubmit={save} className="space-y-4" noValidate>
        <Card>
          <CardHeader>
            <CardTitle>بيانات العميل</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="customerName" required>
                اسم العميل
              </Label>
              <Input
                id="customerName"
                value={form.customerName}
                onChange={(event) => setForm({ ...form, customerName: event.target.value })}
              />
              <FieldError>{errors.customerName}</FieldError>
            </div>
            <div>
              <Label htmlFor="customerPhone" required>
                رقم الموبايل
              </Label>
              <Input
                id="customerPhone"
                dir="ltr"
                value={form.customerPhone}
                onChange={(event) => setForm({ ...form, customerPhone: event.target.value })}
              />
              <FieldError>{errors.customerPhone}</FieldError>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="customerAddress">العنوان</Label>
              <Input
                id="customerAddress"
                value={form.customerAddress ?? ""}
                onChange={(event) => setForm({ ...form, customerAddress: event.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="channel">مصدر الطلب</Label>
              <Select
                id="channel"
                value={form.channel}
                onChange={(event) =>
                  setForm({ ...form, channel: event.target.value as OrderFormInput["channel"] })
                }
              >
                {Object.entries(CHANNEL_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="paymentMethod">طريقة الدفع</Label>
              <Select
                id="paymentMethod"
                value={form.paymentMethod}
                onChange={(event) =>
                  setForm({
                    ...form,
                    paymentMethod: event.target.value as OrderFormInput["paymentMethod"],
                  })
                }
              >
                {Object.entries(PAYMENT_METHOD_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="notes" hint="ملاحظات داخلية، مش بتظهر للعميل">
                ملاحظات
              </Label>
              <Textarea
                id="notes"
                value={form.notes ?? ""}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>الأصناف</CardTitle>
            <span className="text-[12px] font-semibold text-ink-mute">
              الإجمالي: {formatMoney(total)}
            </span>
          </CardHeader>
          <CardContent className="space-y-3">
            {form.items.map((item, index) => (
              <div
                key={index}
                className="grid gap-3 rounded-xl border border-slate-200/80 bg-sand-50/60 p-3 sm:grid-cols-[1.6fr_.6fr_.8fr_auto]"
              >
                <div>
                  <Label htmlFor={`item-name-${index}`} required>
                    الصنف
                  </Label>
                  <Input
                    id={`item-name-${index}`}
                    value={item.name}
                    onChange={(event) => setItem(index, "name", event.target.value)}
                  />
                  <FieldError>{errors[`items.${index}.name`]}</FieldError>
                </div>
                <div>
                  <Label htmlFor={`item-qty-${index}`}>الكمية</Label>
                  <Input
                    id={`item-qty-${index}`}
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={item.quantity}
                    onChange={(event) => setItem(index, "quantity", arDigits(event.target.value))}
                  />
                </div>
                <div>
                  <Label htmlFor={`item-price-${index}`}>السعر</Label>
                  <Input
                    id={`item-price-${index}`}
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    value={item.price}
                    onChange={(event) => setItem(index, "price", arDigits(event.target.value))}
                  />
                </div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-rose-600 hover:bg-rose-50"
                    disabled={form.items.length === 1}
                    aria-label="حذف الصنف"
                    onClick={() =>
                      setForm({ ...form, items: form.items.filter((_, i) => i !== index) })
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
            <FieldError>{errors.items}</FieldError>
            <Button
              type="button"
              variant="subtle"
              size="sm"
              onClick={() =>
                setForm({ ...form, items: [...form.items, { name: "", quantity: 1, price: 0 }] })
              }
            >
              <Plus className="h-4 w-4" />
              إضافة صنف
            </Button>
          </CardContent>
        </Card>

        <FieldError>{serverError}</FieldError>

        <div className="flex justify-end gap-2">
          <Link href={`/dashboard/orders/${params.id}`}>
            <Button type="button" variant="ghost">
              إلغاء
            </Button>
          </Link>
          <Button type="submit" loading={saving} size="lg">
            حفظ التعديلات
          </Button>
        </div>
      </form>
    </div>
  );
}
