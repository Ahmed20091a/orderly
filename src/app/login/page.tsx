"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, PasswordInput } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { CodeStep } from "@/components/site/code-step";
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

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const result = await api.signIn(email, password);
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
    router.push(result.data.isAdmin ? "/admin" : result.data.isCustomer ? "/account/orders" : "/dashboard");
  }

  return (
    <AuthShell
      audience="seller"
      title="تسجيل الدخول"
      subtitle="ادخل على لوحة متجرك لمتابعة الطلبات وتحديث حالتها."
      footer={
        <div className="space-y-1">
          <p>
            معندكش حساب؟{" "}
            <Link href="/register" className="font-semibold text-brand-700 hover:underline">
              أنشئ حساب مجاني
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
        <CodeStep
          email={email.trim()}
          password={password}
          audience="seller"
          autoSend={autoSend}
          onDone={(s) => router.push(s.isAdmin ? "/admin" : "/dashboard")}
          onChangeEmail={() => {
            setStep("form");
            setError("");
          }}
        />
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

        <FieldError>{error}</FieldError>

        <Button type="submit" className="w-full" size="lg" loading={loading}>
          دخول
        </Button>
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
