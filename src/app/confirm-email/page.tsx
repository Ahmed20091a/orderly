"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MailCheck } from "lucide-react";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/api";
import { resendConfirmationAction } from "@/app/actions/auth";

function ConfirmEmail() {
  const api = useApi();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const sent = params.get("sent") === "1";
  const customer = params.get("customer") === "1";
  const [state, setState] = useState<"idle" | "working" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const email = params.get("email") ?? "";
  const [resent, setResent] = useState("");

  useEffect(() => {
    if (sent || !token) return;
    setState("working");
    api.confirmEmail(token).then((r) => {
      if (r.ok) setState("done");
      else {
        setMessage(r.error);
        setState("error");
      }
    });
  }, [api, sent, token]);

  const loginHref = customer ? "/account/login" : "/login";

  return (
    <AuthShell title="تأكيد البريد الإلكتروني" subtitle="الحساب بيتفعل بعد ما تأكد بريدك.">
      {sent && !token ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-[13px] leading-7 text-ink-soft">
            <p className="flex items-center gap-2 font-bold text-ink">
              <MailCheck className="h-4 w-4 text-brand-600" />
              افتح بريدك
            </p>
            <p className="mt-1">بعتنا رسالة تأكيد على {email || "بريدك"}. اضغط على الرابط اللي فيها عشان يتفعل الحساب. لو مش لاقيها شوف مجلد الرسائل غير المرغوبة.</p>
          </div>
          <Button
            variant="outline"
            className="w-full"
            onClick={async () => {
              const r = await resendConfirmationAction(email);
              setResent(r.ok ? "اتبعتت رسالة جديدة لو البريد صحيح." : r.error);
            }}
          >
            إعادة إرسال الرسالة
          </Button>
          {resent ? <p className="text-[12px] text-ink-mute">{resent}</p> : null}
          <p className="text-[12px] text-ink-mute">الدخول مش هيشتغل قبل التأكيد.</p>
        </div>
      ) : sent ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-[13px] leading-7 text-ink-soft">
            <p className="flex items-center gap-2 font-bold text-ink">
              <MailCheck className="h-4 w-4 text-brand-600" />
              رسالة التأكيد
            </p>
            <p className="mt-1">لسه مفيش مزود بريد متصل بالموقع، فبنعرض رسالة التأكيد هنا بدل ما تتبعت. لما المزود يتوصل هتوصلك على بريدك.</p>
            <Link href={`/confirm-email?token=${encodeURIComponent(token)}${customer ? "&customer=1" : ""}`} className="mt-3 block">
              <Button className="w-full">تأكيد البريد</Button>
            </Link>
          </div>
          <p className="text-[12px] text-ink-mute">الدخول مش هيشتغل قبل التأكيد.</p>
        </div>
      ) : state === "done" ? (
        <div className="space-y-4">
          <p className="text-[13px] font-semibold text-ink">تم تأكيد البريد. تقدر تسجل دخول دلوقتي.</p>
          <Link href={loginHref}>
            <Button className="w-full">تسجيل الدخول</Button>
          </Link>
        </div>
      ) : state === "error" ? (
        <p className="text-[13px] font-semibold text-rose-600">{message}</p>
      ) : (
        <p className="text-[13px] text-ink-mute">جاري التأكيد...</p>
      )}
    </AuthShell>
  );
}

export default function ConfirmEmailPage() {
  return (
    <Suspense fallback={null}>
      <ConfirmEmail />
    </Suspense>
  );
}
