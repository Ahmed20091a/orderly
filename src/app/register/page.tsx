"use client";

import { AccountExistsLinks } from "@/components/site/account-exists-links";
import { completeEmail, emailProblem } from "@/lib/email-check";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { NameFields, joinName, nameError } from "@/components/ui/name-fields";
import { Button } from "@/components/ui/button";
import { GoogleButton } from "@/components/site/google-button";
import { FieldError, Input, Label, PasswordInput } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { CodeStep } from "@/components/site/code-step";
import { OnboardingSteps } from "@/components/site/onboarding-steps";
import { useCooldown } from "@/lib/use-cooldown";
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
  const [step, setStep] = useState<"form" | "code">("form");
  const [autoSend, setAutoSend] = useState(false);
  const cooldown = useCooldown();

  function update(key: keyof typeof form) {
    return (event: React.ChangeEvent<HTMLInputElement>) =>
      setForm((prev) => ({ ...prev, [key]: event.target.value }));
  }

  function checkEmail(raw: string) {
    const value = completeEmail(raw);
    if (!value) return;
    if (value !== raw) setForm((prev) => ({ ...prev, email: value }));
    const problem = emailProblem(value);
    setErrors((prev) => {
      const next = { ...prev };
      if (problem) next.email = problem;
      else delete next.email;
      return next;
    });
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (completeEmail(form.email) !== form.email) setForm((prev) => ({ ...prev, email: completeEmail(prev.email) }));

    const nameIssue = nameError(form.firstName, form.lastName);
    const parsed = registerSchema.safeParse({ ...form, email: completeEmail(form.email), ownerName: joinName(form.firstName, form.lastName) });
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
    let result: Awaited<ReturnType<typeof api.signUp>>;
    try {
      result = (await api.signUp(parsed.data)) as typeof result;
    } catch {
      setLoading(false);
      setError("تعذر الاتصال بالخادم، تأكد من الإنترنت وجرب تاني");
      return;
    }
    setLoading(false);

    if (!result.ok) {
      setError(result.error);
      cooldown.fromError(result.error);
      return;
    }
    if (result.data.pendingConfirmation && result.data.confirmToken) {
      router.push(`/confirm-email?sent=1&token=${result.data.confirmToken}`);
      return;
    }
    if (result.data.codeSent) {
      setAutoSend(false);
      setStep("code");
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
      audience="seller"
      mode="register"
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
      <OnboardingSteps kind="account" current={step === "code" ? 2 : 1} className="mb-6" />
      {step === "code" ? (
        <CodeStep
          email={form.email.trim()}
          password={form.password}
          audience="seller"
          autoSend={autoSend}
          onDone={() => {
            toast.push("تم إنشاء المتجر. أهلاً بيك", "success");
            router.push("/dashboard/connections?welcome=1");
          }}
          onChangeEmail={() => setStep("form")}
        />
      ) : (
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
            onBlur={() => checkEmail(form.email)}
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

        <FieldError>{cooldown.left > 0 ? `محاولات كثيرة، جرب تاني بعد ${cooldown.left} ثانية` : error}</FieldError>
        <AccountExistsLinks error={error} loginHref="/login" />

        <Button type="submit" className="w-full" size="lg" loading={loading} disabled={cooldown.left > 0}>
          إنشاء الحساب
        </Button>
        <div className="flex items-center gap-3 text-[12px] text-ink-mute" aria-hidden="true">
          <span className="h-px flex-1 bg-slate-200" />
          <span>أو</span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>
        <GoogleButton type="seller" mode="register" />
        <p className="text-[11.5px] leading-5 text-ink-mute">
          بإنشاء الحساب أنت موافق على استخدام المنصة لإدارة طلبات متجرك.
        </p>
      </form>
      )}
    </AuthShell>
  );
}
