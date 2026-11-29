"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { NameFields, joinName, nameError } from "@/components/ui/name-fields";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, PasswordInput } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { customerRegisterSchema, fieldErrors } from "@/lib/validation";

export default function CustomerRegisterPage() {
  const api = useApi();
  const router = useRouter();
  const [form, setForm] = useState({ firstName: "", lastName: "", phone: "", email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const nameIssue = nameError(form.firstName, form.lastName);
    const parsed = customerRegisterSchema.safeParse({ ...form, name: joinName(form.firstName, form.lastName) });
    if (nameIssue) {
      setErrors({ ...(parsed.success ? {} : fieldErrors(parsed.error)), name: nameIssue });
      return;
    }
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setLoading(true);
    const result = await api.customerSignUp(parsed.data);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data.pendingConfirmation && result.data.confirmToken) {
      router.push(`/confirm-email?sent=1&token=${result.data.confirmToken}&customer=1`);
      return;
    }
    if (result.data.pendingConfirmation) {
      setNotice("بعتنالك رسالة على بريدك، فعّل الحساب وبعدين سجل دخول.");
      return;
    }
    router.push("/account/orders");
  }

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  return (
    <AuthShell
      title="حساب عميل"
      subtitle="اعمل حساب مجاني عشان تتابع كل طلباتك من أي متجر على Orderly."
      footer={
        <p>
          عندك حساب؟{" "}
          <Link href="/account/login" className="font-semibold text-brand-700 hover:underline">
            سجل دخول
          </Link>
        </p>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <NameFields idPrefix="cname" first={form.firstName} last={form.lastName} onFirst={(v) => setForm((p) => ({ ...p, firstName: v }))} onLast={(v) => setForm((p) => ({ ...p, lastName: v }))} error={errors.name} />
        <div>
          <Label htmlFor="phone" required>
            رقم الموبايل
          </Label>
          <Input id="phone" type="tel" dir="ltr" autoComplete="tel" value={form.phone} onChange={set("phone")} />
          <FieldError>{errors.phone}</FieldError>
        </div>
        <div>
          <Label htmlFor="email" required>
            البريد الإلكتروني
          </Label>
          <Input id="email" type="email" dir="ltr" autoComplete="email" value={form.email} onChange={set("email")} />
          <FieldError>{errors.email}</FieldError>
        </div>
        <div>
          <Label htmlFor="password" required>
            كلمة السر
          </Label>
          <PasswordInput id="password" autoComplete="new-password" value={form.password} onChange={set("password")} />
          <FieldError>{errors.password}</FieldError>
        </div>
        <FieldError>{error}</FieldError>
        {notice ? <p role="status" className="rounded-xl bg-brand-50 p-3 text-[13px] text-brand-800">{notice}</p> : null}
        <Button type="submit" className="w-full" size="lg" loading={loading}>
          إنشاء الحساب
        </Button>
      </form>
    </AuthShell>
  );
}
