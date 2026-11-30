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
import { safeNext } from "@/lib/safe-next";
import { useCooldown } from "@/lib/use-cooldown";
import { customerRegisterSchema, fieldErrors } from "@/lib/validation";

export default function CustomerRegisterPage() {
  const api = useApi();
  const router = useRouter();
  const [form, setForm] = useState({ firstName: "", lastName: "", phone: "", email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<"form" | "code">("form");
  const [autoSend, setAutoSend] = useState(false);
  const cooldown = useCooldown();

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
    const parsed = customerRegisterSchema.safeParse({ ...form, email: completeEmail(form.email), name: joinName(form.firstName, form.lastName) });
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
    let result: Awaited<ReturnType<typeof api.customerSignUp>>;
    try {
      result = (await api.customerSignUp(parsed.data)) as typeof result;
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
      router.push(`/confirm-email?sent=1&token=${result.data.confirmToken}&customer=1`);
      return;
    }
    if (result.data.codeSent) {
      setAutoSend(false);
      setStep("code");
      return;
    }
    if (result.data.pendingConfirmation) {
      setNotice("بعتنالك رسالة على بريدك، فعّل الحساب وبعدين سجل دخول.");
      return;
    }
    router.push(safeNext(window.location.search) ?? "/account/orders");
  }

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value });

  return (
    <AuthShell
      audience="customer"
      mode="register"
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
      {step === "code" ? (
        <CodeStep
          email={form.email.trim()}
          password={form.password}
          audience="customer"
          autoSend={autoSend}
          onDone={() => router.push(safeNext(window.location.search) ?? "/account/orders")}
          onChangeEmail={() => setStep("form")}
        />
      ) : (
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
          <Input id="email" type="email" dir="ltr" autoComplete="email" value={form.email} onChange={set("email")} onBlur={() => checkEmail(form.email)} />
          <FieldError>{errors.email}</FieldError>
        </div>
        <div>
          <Label htmlFor="password" required>
            كلمة السر
          </Label>
          <PasswordInput id="password" autoComplete="new-password" value={form.password} onChange={set("password")} />
          <FieldError>{errors.password}</FieldError>
        </div>
        <FieldError>{cooldown.left > 0 ? `محاولات كثيرة، جرب تاني بعد ${cooldown.left} ثانية` : error}</FieldError>
        <AccountExistsLinks error={error} loginHref="/account/login" />
        {notice ? <p role="status" className="rounded-xl bg-brand-50 p-3 text-[13px] text-brand-800">{notice}</p> : null}
        <Button type="submit" className="w-full" size="lg" loading={loading} disabled={cooldown.left > 0}>
          إنشاء الحساب
        </Button>
        <div className="flex items-center gap-3 text-[12px] text-ink-mute" aria-hidden="true">
          <span className="h-px flex-1 bg-slate-200" />
          <span>أو</span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>
        <GoogleButton type="customer" mode="register" />
      </form>
      )}
    </AuthShell>
  );
}
