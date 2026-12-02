"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { GoogleButton } from "@/components/site/google-button";
import { FieldError, Input, Label, PasswordInput } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { CodeStep } from "@/components/site/code-step";
import { ResetNotice } from "@/components/site/reset-notice";
import { safeNext } from "@/lib/safe-next";

export default function CustomerLoginPage() {
  const api = useApi();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<"form" | "code">("form");
  const [autoSend, setAutoSend] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    let result: Awaited<ReturnType<typeof api.signIn>>;
    try {
      result = (await api.signIn(email, password, "customer")) as typeof result;
    } catch {
      setLoading(false);
      setError("تعذر الاتصال بالخادم، تأكد من الإنترنت وجرب تاني");
      return;
    }
    setLoading(false);
    if (!result.ok) {
      if (result.error.includes("تفعّل بريدك")) {
        setAutoSend(true);
        setStep("code");
        return;
      }
      setError(result.error);
      return;
    }
    // admins never reach this: the server refuses admin sign-ins on the public pages
    router.push(result.data.isCustomer ? (safeNext(window.location.search) ?? "/account/orders") : "/dashboard");
  }

  return (
    <AuthShell
      audience="customer"
      title="دخول العميل"
      subtitle="ادخل لحسابك عشان تشوف كل طلباتك من كل المتاجر في مكان واحد مع حالتها ورابط التتبع. ومش لازم حساب: تقدر تتابع أي طلب من رابط التتبع اللي وصلك."
      footer={
        <p>
          معندكش حساب؟{" "}
          <Link href="/account/register" className="font-semibold text-brand-700 hover:underline">
            اعمل حساب
          </Link>
        </p>
      }
    >
      {step === "code" ? (
        <>
        <p role="note" className="mb-3 rounded-xl border border-brand-700/30 bg-brand-50 px-3 py-2 text-[12.5px] leading-6 text-ink-soft">
          حسابك لسه مش مفعّل. بنبعت كود على بريدك مرة واحدة بس لتفعيله، وبعدها تدخل بالبريد وكلمة السر من غير كود.
        </p>
        <CodeStep
          email={email.trim()}
          password={password}
          audience="customer"
          autoSend={autoSend}
          onDone={() => router.push(safeNext(window.location.search) ?? "/account/orders")}
          onChangeEmail={() => {
            setStep("form");
            setError("");
          }}
        />
        </>
      ) : (
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="email" required>
            البريد الإلكتروني
          </Label>
          <Input id="email" type="email" dir="ltr" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <Label htmlFor="password" required>
            كلمة السر
          </Label>
          <PasswordInput id="password"  autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        <ResetNotice />
        <FieldError>{error}</FieldError>
        {error.startsWith("البريد الإلكتروني أو كلمة السر") ? (
          <p className="mt-1 text-[12.5px]">
            <Link href="/account/register" className="font-semibold text-brand-700 hover:underline">
              أنشئ حساب عميل جديد
            </Link>
          </p>
        ) : null}
        <Button type="submit" className="w-full" size="lg" loading={loading}>
          دخول
        </Button>
        <div className="flex items-center gap-3 text-[12px] text-ink-mute" aria-hidden="true">
          <span className="h-px flex-1 bg-slate-200" />
          <span>أو</span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>
        <GoogleButton type="customer" mode="login" />
      </form>
      )}
    </AuthShell>
  );
}
