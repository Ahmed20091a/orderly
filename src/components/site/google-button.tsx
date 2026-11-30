"use client";

import { useState } from "react";
import { startGoogleAction } from "@/app/actions/google";

type Props = { type: "seller" | "customer"; mode: "login" | "register" };

const NOTES: Record<string, string> = {
  unverified: "بريد جوجل ده مش متأكد منه عند جوجل، فمينفعش نكمل بيه.",
  other_type: "البريد ده مسجل بنوع حساب تاني. استخدم صفحة الدخول المناسبة.",
  no_account: "مفيش حساب بالبريد ده. اعمل حساب الأول.",
  expired: "انتهت محاولة الدخول بجوجل، جرب تاني.",
  failed: "تعذر الدخول بجوجل، جرب تاني.",
  relogin: "أمّنا حسابك وقفلنا الجلسات القديمة. اضغط دخول بجوجل مرة تانية.",
  busy: "محاولات كتير، استنى شوية وجرب تاني.",
};

export function GoogleButton({ type, mode }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(() => {
    if (typeof window === "undefined") return "";
    return NOTES[new URLSearchParams(window.location.search).get("google") ?? ""] ?? "";
  });

  async function go() {
    setError("");
    setLoading(true);
    try {
      const r = await startGoogleAction({ type, mode });
      if (!r.ok) {
        setError(r.error);
        setLoading(false);
        return;
      }
      window.location.href = r.data.url;
    } catch {
      setError("حصلت مشكلة في الاتصال، جرب تاني");
      setLoading(false);
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={go}
        disabled={loading}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-[14px] font-semibold text-ink transition hover:bg-slate-50 disabled:opacity-60"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
          <path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.5z" />
          <path fill="#34A853" d="M12 24c3.100 0 5.700-1 7.600-2.800l-3.700-2.900c-1 .7-2.300 1.100-3.900 1.100-3 0-5.500-2-6.400-4.700H1.800v3A12 12 0 0 0 12 24z" />
          <path fill="#FBBC05" d="M5.600 14.700a7.200 7.200 0 0 1 0-4.600v-3H1.800a12 12 0 0 0 0 10.600l3.800-3z" />
          <path fill="#EA4335" d="M12 4.800c1.700 0 3.200.6 4.400 1.700l3.300-3.300A12 12 0 0 0 1.800 7.100l3.800 3C6.500 6.800 9 4.800 12 4.800z" />
        </svg>
        {loading ? "جاري التحويل لجوجل..." : "المتابعة باستخدام جوجل"}
      </button>
      {error ? <p role="alert" className="text-[12.5px] leading-6 text-rose-600">{error}</p> : null}
    </div>
  );
}
