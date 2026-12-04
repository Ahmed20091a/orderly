"use client";

import { SPAM_HINT } from "@/lib/spam-hint";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { IS_DEMO } from "@/lib/config";
import { resetCodeSchema } from "@/lib/validation";

const WAIT_SECONDS = 10;

export default function ForgotPasswordPage() {
  const api = useApi();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [wait, setWait] = useState(0);
  const [audience, setAudience] = useState<"seller" | "customer" | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function sendCode(event?: React.FormEvent) {
    event?.preventDefault();
    if (loading || wait > 0) return;
    setError("");
    setMessage("");
    setLoading(true);
    let result;
    try {
      result = await api.requestPasswordReset(email);
    } catch {
      result = { ok: false as const, error: "حصلت مشكلة في الاتصال، جرب تاني" };
    }
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSent(true);
    setWait(WAIT_SECONDS);
    setMessage(`لو البريد مسجل عندنا، هيوصلك كود من 6 أرقام. الكود صالح 10 دقايق. ${SPAM_HINT}`);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const input = { email, code };
    const parsed = resetCodeSchema.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "راجع البيانات");
      return;
    }
    setSaving(true);
    let result;
    try {
      result = await api.verifyResetCode(input);
    } catch {
      result = { ok: false as const, error: "حصلت مشكلة في الاتصال، جرب تاني" };
    }
    if (!result.ok) {
      setSaving(false);
      setError(result.error);
      return;
    }
    router.push("/forgot-password/new");
  }

  function choose(next: "seller" | "customer" | null) {
    setAudience(next);
    try {
      if (next) sessionStorage.setItem("orderly.reset.audience", next);
      else sessionStorage.removeItem("orderly.reset.audience");
    } catch {
      // private mode: the choice still holds for this page
    }
    setSent(false);
    setCode("");
    setMessage("");
    setError("");
  }

  const footerLinks = (
    <p className="space-x-3 space-x-reverse">
      <Link href="/login" className="font-semibold text-brand-700 hover:underline">
        دخول التاجر
      </Link>
      <Link href="/account/login" className="font-semibold text-brand-700 hover:underline">
        دخول العميل
      </Link>
    </p>
  );

  if (!audience) {
    return (
      <AuthShell title="استرجاع كلمة السر" subtitle="اختار نوع حسابك الأول عشان نوصّلك للمكان الصح." footer={footerLinks}>
        <div className="grid gap-3">
          {(
            [
              { key: "seller", label: "تاجر", hint: "عندي متجر وبدير طلباتي" },
              { key: "customer", label: "عميل", hint: "بشتري وبتابع طلباتي" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => choose(tab.key)}
              className="flex flex-col items-center gap-1 rounded-2xl border border-line bg-white px-4 py-5 text-center shadow-soft transition hover:border-brand-300 hover:shadow-lift"
            >
              <span className="text-[15px] font-bold text-ink">{tab.label}</span>
              <span className="text-[13px] leading-6 text-ink-soft">{tab.hint}</span>
            </button>
          ))}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="استرجاع كلمة السر"
      subtitle={`حساب ${audience === "seller" ? "تاجر" : "عميل"} — ${sent ? "اكتب الكود اللي وصلك على بريدك." : "اكتب بريدك وهنبعتلك كود لإعادة تعيين كلمة السر."}`}
      footer={footerLinks}
    >
      <button type="button" className="mb-3 self-start text-[12px] font-semibold text-brand-700 hover:underline" onClick={() => choose(null)}>
        تغيير نوع الحساب
      </button>
      <form onSubmit={sent ? save : sendCode} className="space-y-4" noValidate>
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
            readOnly={sent}
            required
          />
          {sent ? (
            <button
              type="button"
              className="mt-1 text-[12px] font-semibold text-brand-700 hover:underline"
              onClick={() => {
                setSent(false);
                setCode("");
                setMessage("");
                setError("");
              }}
            >
              تغيير البريد
            </button>
          ) : null}
        </div>

        {sent ? (
          <>
            <div>
              <Label htmlFor="code" required>
                الكود
              </Label>
              <Input
                id="code"
                dir="ltr"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                placeholder="000000"
                required
              />
            </div>
          </>
        ) : null}

        <FieldError>{error}</FieldError>
        {message ? <p className="rounded-xl bg-brand-50 p-3 text-[12.5px] leading-6 text-brand-800">{message}</p> : null}

        {sent ? (
          <>
            <Button type="submit" className="w-full" size="lg" loading={saving}>
              تأكيد الكود
            </Button>
            <Button type="button" variant="outline" className="w-full" disabled={wait > 0 || loading} loading={loading} onClick={() => void sendCode()}>
              {wait > 0 ? `إعادة إرسال الكود بعد ${wait} ثانية` : "إعادة إرسال الكود"}
            </Button>
          </>
        ) : (
          <Button type="submit" className="w-full" size="lg" loading={loading}>
            ابعت الكود
          </Button>
        )}
        {IS_DEMO ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[12px] leading-6 text-amber-800">
            لسه مفيش مزود بريد متصل، فالكود مش بيتبعت حاليًا.
          </p>
        ) : null}
      </form>
    </AuthShell>
  );
}
