"use client";

import Link from "next/link";
import { useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { IS_DEMO } from "@/lib/config";

export default function ForgotPasswordPage() {
  const api = useApi();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    const result = await api.requestPasswordReset(email);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage("لو البريد مسجل عندنا، هيوصلك رابط لإعادة تعيين كلمة السر.");
  }

  return (
    <AuthShell
      title="استرجاع كلمة السر"
      subtitle="اكتب بريدك وهنبعتلك رابط لإعادة تعيين كلمة السر."
      footer={
        <p>
          <Link href="/login" className="font-semibold text-brand-700 hover:underline">
            رجوع لتسجيل الدخول
          </Link>
        </p>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="email" required>
            البريد الإلكتروني
          </Label>
          <Input
            id="email"
            type="email"
            dir="ltr"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@example.com"
            required
          />
        </div>
        <FieldError>{error}</FieldError>
        {message ? (
          <p className="rounded-xl bg-brand-50 p-3 text-[12.5px] leading-6 text-brand-800">
            {message}
          </p>
        ) : null}
        <Button type="submit" className="w-full" size="lg" loading={loading}>
          ابعت رابط الاسترجاع
        </Button>
        {IS_DEMO ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[12px] leading-6 text-amber-800">
            لسه مفيش مزود بريد متصل، فرسائل استرجاع كلمة السر مش بتتبعت حاليًا.
          </p>
        ) : null}
      </form>
    </AuthShell>
  );
}
