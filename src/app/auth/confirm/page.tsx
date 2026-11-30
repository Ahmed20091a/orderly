"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";

type State = "checking" | "done" | "expired" | "invalid";

export default function AuthConfirmPage() {
  const [state, setState] = useState<State>("checking");

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    const code = hash.get("error_code") ?? query.get("error_code") ?? "";
    const failed = hash.get("error") ?? query.get("error");
    // Drop the fragment so tokens never stay in the address bar or history.
    window.history.replaceState(null, "", window.location.pathname);
    if (failed || code) setState(code === "otp_expired" ? "expired" : "invalid");
    // Supabase has already verified the address by the time it redirects here, with either a fragment or a ?code= (PKCE).
    else if (hash.get("type") === "signup" || hash.get("access_token") || query.get("code")) setState("done");
    else setState("invalid");
  }, []);

  return (
    <AuthShell title="تأكيد البريد الإلكتروني" subtitle="الحساب بيتفعل بعد ما تأكد بريدك.">
      {state === "checking" ? (
        <p className="text-[13px] text-ink-mute">جاري التأكيد...</p>
      ) : state === "done" ? (
        <div className="space-y-4">
          <p className="text-[13px] font-semibold text-ink">تم تأكيد البريد. تقدر تسجل دخول دلوقتي.</p>
          <Link href="/login">
            <Button className="w-full">تسجيل الدخول</Button>
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-[13px] font-semibold text-rose-600">
            {state === "expired"
              ? "رابط التأكيد انتهت صلاحيته. اطلب رسالة جديدة من صفحة التسجيل."
              : "رابط التأكيد غير صالح أو اتستخدم قبل كده."}
          </p>
          <Link href="/register">
            <Button className="w-full">رجوع للتسجيل</Button>
          </Link>
        </div>
      )}
    </AuthShell>
  );
}
