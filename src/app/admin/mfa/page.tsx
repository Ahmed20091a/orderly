"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { adminMfaPolicyAction, sendAdminCodeAction, verifyAdminCodeAction } from "@/app/actions/auth";
import { supabaseBrowser } from "@/lib/supabase/client";
import { IS_DEMO } from "@/lib/config";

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
  const [method, setMethod] = useState<"email" | "app">("email");
  const [sent, setSent] = useState(false);
  const [info, setInfo] = useState("");
  const [resendIn, setResendIn] = useState(0);
  // With mandatory TOTP, an enrolled admin cannot fall back to the emailed code here.
  const [emailAllowed, setEmailAllowed] = useState(true);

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
    setInfo("بعتنا كود لبريدك. ممكن يتأخر دقيقة، راجع الـ Spam كمان.");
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
    setReady(true);
    // If an authenticator is already enrolled, open on the app code directly — one less
    // step every login for the common case. Email stays one tap away.
    if (nextMode === "verify") {
      void supabaseBrowser()
        .auth.mfa.listFactors()
        .then(({ data }) => {
          if ((data?.totp ?? []).some((factor) => factor.status === "verified")) setMethod("app");
        })
        .catch(() => undefined);
      void adminMfaPolicyAction()
        .then((policy) => {
          if (policy.enforced && policy.enrolled) {
            setEmailAllowed(false);
            setMethod("app");
          }
        })
        .catch(() => undefined);
    }
  }, []);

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
    const supabase = supabaseBrowser();
    const { data, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: "totp" });
    setLoading(false);
    if (enrollError || !data) {
      setError("تعذر بدء التفعيل، جرب تاني");
      return;
    }
    setFactorId(data.id);
    setQr(data.totp.qr_code);
    setSecret(data.totp.secret);
  }

  async function verify(event?: React.FormEvent, explicit?: string) {
    event?.preventDefault();
    setError("");
    setLoading(true);
    const supabase = supabaseBrowser();

    let id = factorId;
    if (!id) {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      id = (factors?.totp ?? []).find((factor) => factor.status === "verified")?.id ?? "";
    }
    if (!id) {
      setLoading(false);
      setError("مفيش عامل تحقق مفعّل، ابدأ التفعيل الأول");
      return;
    }

    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: id,
      code: (explicit ?? code).trim(),
    });
    setLoading(false);
    if (verifyError) {
      setError("الكود غير صحيح أو منتهي، جرب كود جديد");
      return;
    }
    router.replace("/admin");
  }

  if (!ready) return <div className="min-h-screen bg-ink" />;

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
