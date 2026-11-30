"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, PasswordInput } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { CodeStep } from "@/components/site/code-step";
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
    const result = await api.signIn(email, password, "customer");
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
    router.push(result.data.isCustomer ? (safeNext(window.location.search) ?? "/account/orders") : result.data.isAdmin ? "/admin" : "/dashboard");
  }

  return (
    <AuthShell
      audience="customer"
      title="دخول العميل"
      subtitle="ادخل لحسابك عشان تشوف كل طلباتك وحالتها."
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
        <CodeStep
          email={email.trim()}
          password={password}
          audience="customer"
          autoSend={autoSend}
          onDone={(s) => router.push(safeNext(window.location.search) ?? "/account/orders")}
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
          <Input id="email" type="email" dir="ltr" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <Label htmlFor="password" required>
            كلمة السر
          </Label>
          <PasswordInput id="password"  autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        <FieldError>{error}</FieldError>
        <Button type="submit" className="w-full" size="lg" loading={loading}>
          دخول
        </Button>
      </form>
      )}
    </AuthShell>
  );
}
