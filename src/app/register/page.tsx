"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { NameFields, joinName, nameError } from "@/components/ui/name-fields";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, PasswordInput } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { registerSchema, fieldErrors } from "@/lib/validation";
import { useToast } from "@/components/ui/toast";

export default function RegisterPage() {
  const api = useApi();
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState({
    storeName: "",
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    password: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function update(key: keyof typeof form) {
    return (event: React.ChangeEvent<HTMLInputElement>) =>
      setForm((prev) => ({ ...prev, [key]: event.target.value }));
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");

    const nameIssue = nameError(form.firstName, form.lastName);
    const parsed = registerSchema.safeParse({ ...form, ownerName: joinName(form.firstName, form.lastName) });
    if (nameIssue) {
      setErrors({ ...(parsed.success ? {} : fieldErrors(parsed.error)), ownerName: nameIssue });
      return;
    }
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setLoading(true);
    const result = await api.signUp(parsed.data);
    setLoading(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (result.data.pendingConfirmation && result.data.confirmToken) {
      router.push(`/confirm-email?sent=1&token=${result.data.confirmToken}`);
      return;
    }
    if (result.data.pendingConfirmation) {
      router.push(`/confirm-email?sent=1&email=${encodeURIComponent(result.data.email)}`);
      return;
    }
    toast.push("تم إنشاء المتجر. أهلاً بيك", "success");
    router.push("/dashboard");
  }

  return (
    <AuthShell
      title="أنشئ متجرك"
      subtitle="دقيقة واحدة وتكون جاهز تسجّل أول طلب."
      points={[
        "الخطة المجانية تبدأ من أول طلب",
        "مفيش بيانات دفع مطلوبة",
        "تقدر توقف الحساب في أي وقت",
      ]}
      footer={
        <p>
          عندك حساب بالفعل؟{" "}
          <Link href="/login" className="font-semibold text-brand-700 hover:underline">
            سجّل الدخول
          </Link>
        </p>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="storeName" required>
            اسم المتجر
          </Label>
          <Input
            id="storeName"
            value={form.storeName}
            onChange={update("storeName")}
            placeholder="متجر النور"
            required
          />
          <FieldError>{errors.storeName}</FieldError>
        </div>

        <NameFields idPrefix="owner" first={form.firstName} last={form.lastName} onFirst={(v) => setForm((p) => ({ ...p, firstName: v }))} onLast={(v) => setForm((p) => ({ ...p, lastName: v }))} error={errors.ownerName} />

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="phone" required>
              رقم الموبايل
            </Label>
            <Input
              id="phone"
              dir="ltr"
              inputMode="tel"
              value={form.phone}
              onChange={update("phone")}
              placeholder="01012345678"
              required
            />
            <FieldError>{errors.phone}</FieldError>
          </div>
        </div>

        <div>
          <Label htmlFor="email" required>
            البريد الإلكتروني
          </Label>
          <Input
            id="email"
            type="email"
            dir="ltr"
            autoComplete="email"
            value={form.email}
            onChange={update("email")}
            placeholder="name@example.com"
            required
          />
          <FieldError>{errors.email}</FieldError>
        </div>

        <div>
          <Label htmlFor="password" required hint="8 حروف ورقم على الأقل">
            كلمة السر
          </Label>
          <PasswordInput
            id="password"
           
            autoComplete="new-password"
            value={form.password}
            onChange={update("password")}
            placeholder="••••••••"
            required
          />
          <FieldError>{errors.password}</FieldError>
        </div>

        <FieldError>{error}</FieldError>

        <Button type="submit" className="w-full" size="lg" loading={loading}>
          إنشاء الحساب
        </Button>
        <p className="text-[11.5px] leading-5 text-ink-mute">
          بإنشاء الحساب أنت موافق على استخدام المنصة لإدارة طلبات متجرك.
        </p>
      </form>
    </AuthShell>
  );
}
