"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { completeGoogleProfileAction } from "@/app/actions/google";

export default function ChooseAccountPage() {
  const router = useRouter();
  const [type, setType] = useState<"seller" | "customer">(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("t") === "customer" ? "customer" : "seller",
  );
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const r = await completeGoogleProfileAction({ type, name, phone });
      if (!r.ok) {
        setError(r.error);
        setLoading(false);
        return;
      }
      router.replace(r.data.type === "customer" ? "/account/orders" : "/dashboard");
    } catch {
      setError("حصلت مشكلة في الاتصال، جرب تاني");
      setLoading(false);
    }
  }

  const opt = (value: "seller" | "customer", title: string, hint: string) => (
    <button
      type="button"
      onClick={() => setType(value)}
      aria-pressed={type === value}
      className={`flex-1 rounded-xl border p-3 text-right transition ${type === value ? "border-brand-600 bg-brand-50" : "border-slate-200 bg-white"}`}
    >
      <p className="text-[14px] font-bold text-ink">{title}</p>
      <p className="mt-0.5 text-[12px] leading-5 text-ink-mute">{hint}</p>
    </button>
  );

  return (
    <AuthShell title="كمّل إنشاء حسابك" subtitle="اختار نوع الحساب. النوع مينفعش يتغير بعد كده.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="flex gap-2">
          {opt("seller", "تاجر", "إدارة الطلبات وفتح متجر")}
          {opt("customer", "عميل", "تتبع طلباتك وتطلب من المتاجر")}
        </div>
        <div>
          <Label htmlFor="name" required>
            {type === "seller" ? "اسم المتجر" : "اسمك"}
          </Label>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        </div>
        <div>
          <Label htmlFor="phone">رقم الموبايل</Label>
          <Input id="phone" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} />
        </div>
        <FieldError>{error}</FieldError>
        <Button type="submit" className="w-full" size="lg" loading={loading}>
          إنشاء الحساب
        </Button>
      </form>
    </AuthShell>
  );
}
