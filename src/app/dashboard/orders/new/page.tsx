"use client";

import { uiTotal } from "@/lib/limits";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldError, Input, Label, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { arDigits } from "@/lib/pricing";
import { orderInputSchema, type OrderFormInput } from "@/lib/validation";
import { CHANNEL_LABEL, PAYMENT_METHOD_LABEL, formatMoney } from "@/lib/utils";
import Link from "next/link";

const defaults: OrderFormInput = {
  customerName: "",
  customerPhone: "",
  customerAddress: "",
  channel: "whatsapp",
  notes: "",
  paymentMethod: "cash",
  paymentStatus: "unpaid",
  deliveryStatus: "pending",
  items: [{ name: "", quantity: 1, price: 0 }],
};

export default function NewOrderPage() {
  const api = useApi();
  const router = useRouter();
  const toast = useToast();
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<OrderFormInput>({
    resolver: zodResolver(orderInputSchema),
    defaultValues: defaults,
    mode: "onBlur",
  });

  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  const items = watch("items");

  // recomputed on every render: watch() returns the same array reference while typing
  const total = uiTotal(items ?? []);

  async function onSubmit(values: OrderFormInput) {
    setServerError("");
    setSaving(true);
    const result = await api.createOrder(values);
    setSaving(false);
    if (!result.ok) {
      setServerError(result.error);
      return;
    }
    toast.push("تم تسجيل الطلب", "success");
    router.push(`/dashboard/orders/${result.data.id}`);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center gap-3">
        <Link
          href="/dashboard/orders"
          className="grid h-9 w-9 place-items-center rounded-xl bg-white text-ink-soft ring-1 ring-inset ring-slate-200 transition hover:text-ink"
          aria-label="رجوع"
        >
          <ArrowRight className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-xl font-extrabold text-ink">طلب جديد</h1>
          <p className="mt-0.5 text-[12.5px] text-ink-mute">
            سجّل بيانات العميل والأصناف، والباقي بيتحسب تلقائي.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Card>
          <CardHeader>
            <CardTitle>بيانات العميل</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="customerName" required>
                اسم العميل
              </Label>
              <Input id="customerName" {...register("customerName")} placeholder="منى عبد الرحمن" />
              <FieldError>{errors.customerName?.message}</FieldError>
            </div>
            <div>
              <Label htmlFor="customerPhone" required>
                رقم الموبايل
              </Label>
              <Input
                id="customerPhone"
                dir="ltr"
                inputMode="tel"
                {...register("customerPhone")}
                placeholder="01012345678"
              />
              <FieldError>{errors.customerPhone?.message}</FieldError>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="customerAddress" hint="اختياري">
                العنوان
              </Label>
              <Input
                id="customerAddress"
                {...register("customerAddress")}
                placeholder="القاهرة، مدينة نصر، شارع..."
              />
              <FieldError>{errors.customerAddress?.message}</FieldError>
            </div>
            <div>
              <Label htmlFor="channel">مصدر الطلب</Label>
              <Select id="channel" {...register("channel")}>
                {Object.entries(CHANNEL_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="paymentMethod">طريقة الدفع</Label>
              <Select id="paymentMethod" {...register("paymentMethod")}>
                {Object.entries(PAYMENT_METHOD_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="paymentStatus">حالة الدفع</Label>
              <Select id="paymentStatus" {...register("paymentStatus")}>
                <option value="unpaid">غير مدفوع</option>
                <option value="partial">مدفوع جزئيًا</option>
                <option value="paid">مدفوع</option>
                <option value="refunded">مسترد</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="deliveryStatus">حالة التوصيل</Label>
              <Select id="deliveryStatus" {...register("deliveryStatus")}>
                <option value="pending">بانتظار التوصيل</option>
                <option value="out_for_delivery">في الطريق</option>
                <option value="delivered">تم التوصيل</option>
                <option value="failed">فشل التوصيل</option>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label htmlFor="notes" hint="اختياري">
                ملاحظات
              </Label>
              <Textarea id="notes" {...register("notes")} placeholder="مثال: التوصيل بعد العصر" />
              <FieldError>{errors.notes?.message}</FieldError>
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
            {fields.map((field, index) => (
              <div
                key={field.id}
                className="grid gap-3 rounded-xl border border-slate-200/80 bg-sand-50/60 p-3 sm:grid-cols-[1.6fr_.6fr_.8fr_auto]"
              >
                <div>
                  <Label htmlFor={`items.${index}.name`} required>
                    الصنف
                  </Label>
                  <Input
                    id={`items.${index}.name`}
                    {...register(`items.${index}.name` as const)}
                    placeholder="اسم المنتج"
                  />
                  <FieldError>{errors.items?.[index]?.name?.message}</FieldError>
                </div>
                <div>
                  <Label htmlFor={`items.${index}.quantity`}>الكمية</Label>
                  <Input
                    id={`items.${index}.quantity`}
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    {...register(`items.${index}.quantity` as const, { setValueAs: (v) => Number(arDigits(String(v))) || 0 })}
                  />
                  <FieldError>{errors.items?.[index]?.quantity?.message}</FieldError>
                </div>
                <div>
                  <Label htmlFor={`items.${index}.price`}>السعر</Label>
                  <Input
                    id={`items.${index}.price`}
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    {...register(`items.${index}.price` as const, { setValueAs: (v) => Number(arDigits(String(v))) || 0 })}
                  />
                  <FieldError>{errors.items?.[index]?.price?.message}</FieldError>
                </div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => (fields.length > 1 ? remove(index) : null)}
                    disabled={fields.length === 1}
                    aria-label="حذف الصنف"
                    className="text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}

            <FieldError>{errors.items?.message}</FieldError>

            <Button
              type="button"
              variant="subtle"
              size="sm"
              onClick={() => append({ name: "", quantity: 1, price: 0 })}
            >
              <Plus className="h-4 w-4" />
              إضافة صنف
            </Button>
          </CardContent>
        </Card>

        <FieldError>{errors.items?.message ?? errors.items?.root?.message}</FieldError>
        <FieldError>{serverError}</FieldError>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Link href="/dashboard/orders">
            <Button type="button" variant="ghost">
              إلغاء
            </Button>
          </Link>
          <Button type="submit" loading={saving} size="lg">
            حفظ الطلب
          </Button>
        </div>
      </form>
    </div>
  );
}
