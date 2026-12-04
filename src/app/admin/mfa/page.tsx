"use client";

import { SPAM_HINT } from "@/lib/spam-hint";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { adminMfaPolicyAction, mfaEnrollAction, mfaHasVerifiedFactorAction, mfaVerifyAction, recordTotpSignInAction, sendAdminCodeAction, verifyAdminCodeAction } from "@/app/actions/auth";
import { IS_DEMO } from "@/lib/config";
import { adminEmailCodeAllowed, adminMfaHoldsShell, resolveAdminMfa, verifyThenRecord, type AdminMfaForm, type AdminMfaPolicy } from "@/lib/admin-mfa";

type Mode = "enroll" | "verify";

export default function AdminMfaPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("verify");
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const [factorId, setFactorId] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [ready, setReady] = useState(false);
  // null until the policy resolves: neither form may render before we know whether the
  // emailed code can unlock anything (see src/lib/admin-mfa.ts).
  const [method, setMethod] = useState<AdminMfaForm | null>(null);
  const [policy, setPolicy] = useState<AdminMfaPolicy>(null);
  // Bumped by the retry button. It is a dependency of the resolving effect, which is what
  // makes "try again" actually run the two requests again instead of refreshing a page whose
  // effect never re-runs.
  const [retry, setRetry] = useState(0);
  const [sent, setSent] = useState(false);
  const [info, setInfo] = useState("");
  const [resendIn, setResendIn] = useState(0);
  // With mandatory TOTP, an enrolled admin cannot fall back to the emailed code here.
  const emailAllowed = adminEmailCodeAllowed(policy);

  // Resend countdown: mirrors the server's ~1 minute too_soon window so the button
  // is only clickable when a new code can actually be issued.
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function sendCode() {
    setError("");
    setInfo("");
    setLoading(true);
    const r = await sendAdminCodeAction();
    setLoading(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setSent(true);
    setResendIn(60);
    setInfo(`بعتنا كود لبريدك. ممكن يتأخر دقيقة. ${SPAM_HINT}`);
  }

  // Auto-submit once a 6-digit code is complete, so the admin never leaves the keyboard.
  function onCodeChange(value: string, submit: (digits: string) => void) {
    const digits = value.replace(/\D/g, "").slice(0, 6);
    setCode(digits);
    if (digits.length === 6) submit(digits);
  }

  async function verifyEmailCode(event?: React.FormEvent, explicit?: string) {
    event?.preventDefault();
    setError("");
    setLoading(true);
    const r = await verifyAdminCodeAction(explicit ?? code);
    setLoading(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    router.replace("/admin");
    router.refresh();
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nextMode = params.get("mode") === "enroll" ? "enroll" : "verify";
    setMode(nextMode);
    if (nextMode === "enroll") {
      setReady(true);
      return;
    }
    let cancelled = false;
    // Both answers are needed before a form is drawn: the factor says which field is useful,
    // the policy says whether the emailed code is allowed at all. Drawing the email form
    // first and switching afterwards is what flashed an unusable option at an admin whose
    // authenticator is enrolled while the policy enforces it.
    // allSettled inside resolveAdminMfa, so a rejection is a failure state and never a false
    // answer that opens the emailed form.
    void resolveAdminMfa({ factor: mfaHasVerifiedFactorAction, policy: adminMfaPolicyAction }).then((result) => {
      if (cancelled) return;
      setPolicy(result.policy);
      setMethod(result.form);
      setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [retry]);

  if (IS_DEMO) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink px-4">
        <div className="max-w-sm rounded-2xl bg-white p-6 text-center">
          <ShieldCheck className="mx-auto h-8 w-8 text-brand-600" />
          <h1 className="mt-3 text-[16px] font-extrabold text-ink">التحقق بخطوتين</h1>
          <p className="mt-2 text-[12.5px] leading-6 text-ink-mute">
            التحقق بخطوتين بيشتغل بعد ربط قاعدة البيانات.
          </p>
          <Link href="/admin" className="mt-4 block">
            <Button className="w-full">رجوع للوحة الإدارة</Button>
          </Link>
        </div>
      </div>
    );
  }

  async function startEnroll() {
    setError("");
    setLoading(true);
    const r = await mfaEnrollAction();
    setLoading(false);
    if (!r.ok) {
      setError("تعذر بدء التفعيل، جرب تاني");
      return;
    }
    const data = r.data;
    setFactorId(data.id);
    setQr(data.qr);
    setSecret(data.secret);
  }

  async function verify(event?: React.FormEvent, explicit?: string) {
    event?.preventDefault();
    setError("");
    setLoading(true);
    // The audit row (admin.signed_in, method totp) is written by the server on this request,
    // which now carries the aal2 token; a rejected code records nothing.
    const r = await verifyThenRecord(
      () => mfaVerifyAction(factorId, (explicit ?? code).trim()),
      recordTotpSignInAction,
    );
    setLoading(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    router.replace("/admin");
  }

  // Enrolling has no policy decision to wait for, so a null method must not blank it.
  if (adminMfaHoldsShell({ ready, mode, method })) return <div className="min-h-screen bg-ink" />;

  // The policy did not arrive, so neither form may be drawn: an emailed code that cannot be
  // checked against the policy is exactly what put an unusable option on this screen before.
  if (method === "unknown") {
    return (
      <div className="grid min-h-screen place-items-center bg-ink px-4 py-10">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 text-center">
          <h1 className="text-[16px] font-extrabold text-ink">تعذر التحقق من إعدادات الأمان</h1>
          <p className="mt-2 text-[12.5px] leading-6 text-ink-mute">
            مقدرناش نقرأ إعدادات التحقق بخطوتين دلوقتي، فمش هنسيبك تدخل بطريقة ممكن تكون مقفولة.
          </p>
          <Button
            className="mt-4 w-full"
            onClick={() => {
              // Clear the state first so the shell shows while the two requests run again.
              setReady(false);
              setMethod(null);
              setPolicy(null);
              setRetry((n) => n + 1);
            }}
          >
            حاول تاني
          </Button>
          <Link href="/admin/login" className="mt-3 block text-[11.5px] text-ink-mute hover:text-ink">
            استخدام حساب تاني
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-screen place-items-center bg-ink px-4 py-10">
      <div className="w-full max-w-md rounded-2xl bg-white p-6">
        <div className="flex items-center gap-2">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-[16px] font-extrabold text-ink">التحقق بخطوتين</h1>
            <p className="text-[11.5px] text-ink-mute">إلزامي لحساب الإدارة قبل أي عملية.</p>
          </div>
        </div>

        {mode === "enroll" ? (
          <div className="mt-5 space-y-4">
            {qr ? (
              <>
                <p className="text-[12.5px] leading-6 text-ink-soft">
                  امسح الكود بتطبيق المصادقة (Google Authenticator أو أي تطبيق TOTP)، وبعدين اكتب
                  الكود المكوّن من 6 أرقام.
                </p>
                {/* Shown as an <img>: an SVG loaded this way cannot run scripts, and no HTML is injected. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  alt="QR code"
                  className="mx-auto w-44 rounded-xl border border-slate-200 bg-white p-2"
                  src={qr.startsWith("data:image/") ? qr : `data:image/svg+xml;utf8,${encodeURIComponent(qr)}`}
                />
                <div className="rounded-lg bg-sand-50 px-3 py-2">
                  <p className="text-[11px] text-ink-mute">لو مش قادر تمسح الكود، اكتب المفتاح ده يدوي في التطبيق:</p>
                  <p className="mt-1 select-all break-all font-mono text-[13px] font-bold leading-6 tracking-wide text-ink" dir="ltr">
                    {secret}
                  </p>
                  <button
                    type="button"
                    className="mt-1 text-[12px] font-semibold text-brand-600 underline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(secret).then(() => setCopied(true));
                    }}
                  >
                    {copied ? "تم النسخ" : "نسخ المفتاح"}
                  </button>
                </div>
              </>
            ) : (
              <Button className="w-full" loading={loading} onClick={startEnroll}>
                ابدأ تفعيل التحقق بخطوتين
              </Button>
            )}

            {qr ? (
              <form onSubmit={verify} className="space-y-3">
                <div>
                  <Label htmlFor="code" required>
                    كود التحقق
                  </Label>
                  <Input
                    id="code"
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    autoFocus
                    value={code}
                    onChange={(event) => onCodeChange(event.target.value, (d) => verify(undefined, d))}
                    placeholder="123456"
                  />
                </div>
                <FieldError>{error}</FieldError>
                <Button type="submit" className="w-full" loading={loading}>
                  تأكيد وتفعيل
                </Button>
              </form>
            ) : (
              <FieldError>{error}</FieldError>
            )}
          </div>
        ) : method === "email" ? (
          <div className="mt-5 space-y-3">
            <p className="text-[12.5px] leading-6 text-ink-soft">هنبعتلك كود من 6 أرقام على بريد حساب الإدارة. الكود صالح 10 دقايق ويتستخدم مرة واحدة.</p>
            <Button className="w-full" loading={loading} variant={sent ? "outline" : "primary"} onClick={sendCode} disabled={resendIn > 0}>
              {resendIn > 0 ? `ابعت كود جديد (${resendIn})` : sent ? "ابعت كود جديد" : "ابعت الكود لبريدي"}
            </Button>
            <form onSubmit={verifyEmailCode} className="space-y-3">
              <div>
                <Label htmlFor="emailcode" required>
                  الكود اللي وصلك
                </Label>
                <Input
                  id="emailcode"
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  value={code}
                  onChange={(event) => onCodeChange(event.target.value, (d) => verifyEmailCode(undefined, d))}
                  placeholder="123456"
                />
              </div>
              {info ? <p className="text-[11.5px] text-ink-mute">{info}</p> : null}
              <FieldError>{error}</FieldError>
              <Button type="submit" className="w-full" loading={loading}>
                تأكيد الدخول
              </Button>
            </form>
            <button type="button" className="block w-full text-center text-[11.5px] text-ink-mute hover:text-ink" onClick={() => { setMethod("app"); setError(""); setCode(""); }}>
              استخدام تطبيق المصادقة بدل البريد
            </button>
            <Link href="/admin/login" className="block text-center text-[11.5px] text-ink-mute hover:text-ink">
              استخدام حساب تاني
            </Link>
          </div>
        ) : (
          <form onSubmit={verify} className="mt-5 space-y-3">
            <div>
              <Label htmlFor="code" required>
                كود التحقق من التطبيق
              </Label>
              <Input
                id="code"
                dir="ltr"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                autoFocus
                value={code}
                onChange={(event) => onCodeChange(event.target.value, (d) => verify(undefined, d))}
                placeholder="123456"
              />
            </div>
            <FieldError>{error}</FieldError>
            <Button type="submit" className="w-full" loading={loading}>
              تأكيد الدخول
            </Button>
            {emailAllowed ? (
              <button type="button" className="block w-full text-center text-[11.5px] text-ink-mute hover:text-ink" onClick={() => { setMethod("email"); setError(""); setCode(""); }}>
                الرجوع لكود البريد
              </button>
            ) : null}
          </form>
        )}
      </div>
    </div>
  );
}
