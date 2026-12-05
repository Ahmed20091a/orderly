"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Link2,
  MessageCircle,
  Pencil,
  Phone,
  MapPin,
  Trash2,
  Truck,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Select, Textarea, Label } from "@/components/ui/field";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import {
  CHANNEL_LABEL,
  DELIVERY_STATUS_LABEL,
  ORDER_STATUS_FLOW,
  ORDER_STATUS_LABEL,
  PAYMENT_METHOD_LABEL,
  PAYMENT_STATUS_LABEL,
  formatDateTime,
  formatMoney,
  whatsappShareLink,
} from "@/lib/utils";
import type { Order, Seller } from "@/lib/types";

export default function OrderDetailPage() {
  const api = useApi();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const toast = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [seller, setSeller] = useState<Seller | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [orderResult, sellerResult] = await Promise.all([
      api.getOrder(params.id),
      api.getSeller(),
    ]);
    if (orderResult.ok) {
      setOrder(orderResult.data);
      setNotes(orderResult.data.notes ?? "");
    } else {
      setError(orderResult.error);
    }
    if (sellerResult.ok) setSeller(sellerResult.data);
    setLoading(false);
  }, [api, params.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function patch(
    values: {
      status?: string;
      paymentStatus?: string;
      deliveryStatus?: string;
      notes?: string;
    },
    key = "save",
  ) {
    if (!order) return;
    setBusy(true);
    setPendingKey(key);
    const result = await api.updateOrder(order.id, values);
    setBusy(false);
    setPendingKey(null);
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    setOrder(result.data);
    toast.push("تم تحديث الطلب", "success");
  }

  async function copyLink() {
    if (!order) return;
    const url = `${window.location.origin}/track/${order.publicId}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.push("تم نسخ رابط التتبع", "success");
    } catch {
      window.prompt("انسخ الرابط:", url);
    }
  }

  function shareOnWhatsApp() {
    if (!order) return;
    const url = `${window.location.origin}/track/${order.publicId}`;
    const text = `أهلاً ${order.customerName}، تقدر تتابع طلبك من الرابط ده:\n${url}`;
    window.open(whatsappShareLink(order.customerPhone, text), "_blank", "noopener");
  }

  function confirmOnWhatsApp() {
    if (!order) return;
    const lines = order.items.map((i) => `${i.name} × ${i.quantity}`).join("، ");
    const where = order.governorate ? `\nالتوصيل: ${order.governorate}` : "";
    const text = `أهلاً ${order.customerName}، طلبك من ${seller?.storeName ?? "متجرنا"}:\n${lines}\nالإجمالي: ${formatMoney(order.total, seller?.currency ?? "EGP")}${where}\nلو البيانات صح رد بكلمة "تأكيد" وهنجهز الطلب. لو محتاج تعديل قولنا هنا.`;
    window.open(whatsappShareLink(order.customerPhone, text), "_blank", "noopener");
  }

  async function remove() {
    if (!order) return;
    setBusy(true);
    const result = await api.deleteOrder(order.id);
    setBusy(false);
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    toast.push("تم حذف الطلب", "success");
    router.push("/dashboard/orders");
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="h-24 animate-pulse rounded-2xl bg-white" />
        <div className="h-64 animate-pulse rounded-2xl bg-white" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-md space-y-3 py-16 text-center">
        <p className="text-[15px] font-bold text-ink">{error || "الطلب غير موجود"}</p>
        <Link href="/dashboard/orders">
          <Button variant="outline">رجوع للطلبات</Button>
        </Link>
      </div>
    );
  }

  const currency = seller?.currency ?? "EGP";
  const trackUrl = `/track/${order.publicId}`;
  const flowIndex = ORDER_STATUS_FLOW.indexOf(order.status);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/orders"
            className="grid h-9 w-9 place-items-center rounded-xl bg-white text-ink-soft ring-1 ring-inset ring-slate-200 transition hover:text-ink"
            aria-label="رجوع"
          >
            <ArrowRight className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-extrabold text-ink">{order.customerName}</h1>
              <StatusBadge status={order.status} />
            </div>
            <p className="mt-0.5 text-[12px] text-ink-mute">
              طلب رقم <span dir="ltr">#{order.publicId.slice(0, 8)}</span> ·{" "}
              {formatDateTime(order.createdAt)}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
        <Link href={`/dashboard/orders/${order.id}/edit`}>
          <Button variant="outline" size="sm">
            <Pencil className="h-4 w-4" />
            تعديل
          </Button>
        </Link>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setConfirmDelete(true)}
          aria-label="حذف الطلب"
          className="text-rose-600 hover:bg-rose-50"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
        </div>
      </div>

      <Card>
        <CardContent>
          <div className="flex items-center justify-between gap-1">
            {ORDER_STATUS_FLOW.map((status, index) => {
              const done = flowIndex >= index && order.status !== "cancelled";
              return (
                <div key={status} className="flex flex-1 flex-col items-center gap-1.5">
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ${
                      done ? "bg-brand-600 text-white" : "bg-slate-100 text-ink-mute"
                    }`}
                  >
                    {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                  </div>
                  <span
                    className={`text-center text-[10.5px] font-semibold ${
                      done ? "text-brand-800" : "text-ink-mute"
                    }`}
                  >
                    {ORDER_STATUS_LABEL[status]}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            {ORDER_STATUS_FLOW.map((status) => (
              <Button
                key={status}
                size="sm"
                variant={order.status === status ? "primary" : "outline"}
                disabled={busy}
                loading={pendingKey === status}
                onClick={() =>
                  patch(status === "delivered" ? { status, deliveryStatus: "delivered" } : { status }, status)
                }
              >
                {ORDER_STATUS_LABEL[status]}
              </Button>
            ))}
            <Button
              size="sm"
              variant={order.status === "cancelled" ? "danger" : "outline"}
              disabled={busy}
              loading={pendingKey === "cancel"}
              onClick={() => patch({ status: "cancelled" }, "cancel")}
              className="text-rose-600"
            >
              إلغاء الطلب
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || (order.status === "delivered" && order.deliveryStatus === "delivered" && order.paymentStatus === "paid")}
              loading={pendingKey === "deliver"}
              onClick={() => patch({ status: "delivered", deliveryStatus: "delivered", paymentStatus: "paid" }, "deliver")}
            >
              تسليم وتحصيل مع بعض
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-ink-mute" />
              الدفع
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label>حالة الدفع</Label>
              <Select
                value={order.paymentStatus}
                disabled={busy}
                onChange={(event) => patch({ paymentStatus: event.target.value })}
              >
                {Object.entries(PAYMENT_STATUS_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <p className="text-[12px] text-ink-mute">
              الطريقة: {PAYMENT_METHOD_LABEL[order.paymentMethod]}
            </p>
            {order.paymentStatus === "refunded" && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-[12px] leading-5 text-amber-800 ring-1 ring-amber-200">
                ده تسجيل للاسترداد بس، مش تحويل فلوس. رجّع المبلغ للعميل بنفسك (كاش أو من لوحة Paymob للمدفوعات الإلكترونية). الإيراد بيتخصم لما الاسترداد يتأكد كمكتمل.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-ink-mute" />
              التوصيل
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label>حالة التوصيل</Label>
              <Select
                value={order.deliveryStatus}
                disabled={busy}
                onChange={(event) => patch({ deliveryStatus: event.target.value })}
              >
                {Object.entries(DELIVERY_STATUS_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </div>
            <p className="flex items-start gap-1.5 text-[12px] leading-5 text-ink-mute">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {order.customerAddress || "مفيش عنوان مسجل"}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>الأصناف</CardTitle>
          <Badge>{order.items.length} صنف</Badge>
        </CardHeader>
        <CardContent className="space-y-2">
          {order.items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between rounded-xl bg-sand-50 px-3 py-2.5"
            >
              <div>
                <p className="text-[13px] font-semibold text-ink">{item.name}</p>
                <p className="text-[11px] text-ink-mute">
                  {item.quantity} × {formatMoney(item.price, currency)}
                </p>
              </div>
              <span className="text-[13px] font-bold text-ink">
                {formatMoney(item.quantity * item.price, currency)}
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between border-t border-slate-200 pt-3">
            <span className="text-[13px] font-bold text-ink">الإجمالي</span>
            <span className="text-[16px] font-extrabold text-brand-700">
              {formatMoney(order.total, currency)}
            </span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-ink-mute" />
            رابط تتبع العميل
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p
            className="break-all rounded-xl bg-sand-50 px-3 py-2.5 text-[12px] text-ink-soft"
            dir="ltr"
          >
            /track/{order.publicId}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={copyLink}>
              <Copy className="h-4 w-4" />
              نسخ الرابط
            </Button>
            <Button size="sm" variant="subtle" onClick={shareOnWhatsApp}>
              <MessageCircle className="h-4 w-4" />
              إرسال واتساب
            </Button>
            <Button size="sm" variant="subtle" onClick={confirmOnWhatsApp}>
              <Check className="h-4 w-4" />
              طلب تأكيد من العميل
            </Button>
            <Link href={`/dashboard/orders/${order.id}/invoice`} target="_blank">
              <Button size="sm" variant="ghost">
                فاتورة للطباعة
              </Button>
            </Link>
            <Link href={trackUrl} target="_blank">
              <Button size="sm" variant="ghost">
                معاينة الصفحة
              </Button>
            </Link>
          </div>
          <p className="text-[11.5px] leading-5 text-ink-mute">
            الرابط طويل وعشوائي، ومحدش يقدر يوصل لطلب تاني بتغيير الرقم.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ملاحظات</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="ملاحظات داخلية عن الطلب"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[12px] text-ink-mute" dir="ltr">
              <Phone className="h-3.5 w-3.5" />
              {order.customerPhone}
            </p>
            <Button size="sm" disabled={busy} onClick={() => patch({ notes })}>
              حفظ الملاحظات
            </Button>
          </div>
          <p className="text-[11.5px] text-ink-mute">
            مصدر الطلب: {CHANNEL_LABEL[order.channel]} · آخر تحديث {formatDateTime(order.updatedAt)}
          </p>
        </CardContent>
      </Card>

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="حذف الطلب"
        description="هيتحذف الطلب وأصنافه نهائيًا، ورابط التتبع هيبقى غير صالح. مش ممكن التراجع."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              إلغاء
            </Button>
            <Button variant="danger" loading={busy} onClick={remove}>
              حذف نهائي
            </Button>
          </>
        }
      />
    </div>
  );
}
