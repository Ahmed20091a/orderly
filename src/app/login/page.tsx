"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { GoogleButton } from "@/components/site/google-button";
import { FieldError, Input, Label, PasswordInput } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { safeDashboardNext, safeNext } from "@/lib/safe-next";
import { CodeStep } from "@/components/site/code-step";
import { ResetNotice } from "@/components/site/reset-notice";
import { IS_DEMO } from "@/lib/config";

export default function LoginPage() {
  const api = useApi();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<"form" | "code">("form");
  const [autoSend, setAutoSend] = useState(false);

  function landing(s: { isAdmin?: boolean; isCustomer?: boolean }) {
    // admins never reach this: the server refuses admin sign-ins on the public pages
    if (s.isCustomer) return safeNext(window.location.search) ?? "/account/orders";
    return safeDashboardNext(window.location.search) ?? "/dashboard";
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    let result: Awaited<ReturnType<typeof api.signIn>>;
    try {
      result = (await api.signIn(email, password, "seller")) as typeof result;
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
    router.push(landing(result.data));
  }

  return (
    <AuthShell
      audience="seller"
      title="دخول التاجر"
      subtitle="ادخل على لوحة متجرك لمتابعة الطلبات وتحديث حالتها."
      footer={
        <div className="space-y-1">
          <p>
            معندكش حساب؟{" "}
            <Link href="/register" className="font-semibold text-brand-700 hover:underline">
              أنشئ حساب جديد
            </Link>
          </p>
          <p>
            <Link href="/forgot-password" className="hover:text-ink">
              نسيت كلمة السر؟
            </Link>
          </p>
        </div>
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
          audience="seller"
          autoSend={autoSend}
          onDone={(s) => router.push(landing(s))}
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
          <Input
            id="email"
            type="email"
            dir="ltr"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@example.com"
            required
          />
        </div>
        <div>
          <Label htmlFor="password" required>
            كلمة السر
          </Label>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            required
          />
        </div>

        <ResetNotice />
        <FieldError>{error}</FieldError>
        {error.startsWith("البريد الإلكتروني أو كلمة السر") ? (
          <p className="mt-1 text-[12.5px]">
            <Link href="/register" className="font-semibold text-brand-700 hover:underline">
              أنشئ حساب تاجر جديد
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
        <GoogleButton type="seller" mode="login" />
      </form>
      )}

      {IS_DEMO ? (
        <p className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[12px] leading-6 text-ink-soft">
          الحسابات والبيانات محفوظة في متصفحك فقط لحد ما يتم ربط قاعدة البيانات.
        </p>
      ) : null}
    </AuthShell>
  );
}
