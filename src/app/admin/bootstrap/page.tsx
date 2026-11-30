"use client";

import Link from "next/link";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { IS_DEMO } from "@/lib/config";

export default function AdminBootstrapPage() {
  const api = useApi();
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const result = await api.claimAdmin(token);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDone(true);
  }

  return (
    <div className="grid min-h-screen place-items-center bg-ink px-4 py-10">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center text-center">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/10 text-brand-300">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-xl font-extrabold text-white">تهيئة أول حساب إدارة</h1>
          <p className="mt-1 text-[12.5px] leading-6 text-white/60">
            الصفحة دي بتشتغل مرة واحدة فقط: لازم جدول الأدمن يكون فاضي، ورمز التهيئة يكون مضبوط على
            السيرفر.
          </p>
        </div>

        {done ? (
          <div className="mt-7 rounded-2xl bg-white p-5 text-center">
            <p className="text-[14px] font-bold text-brand-700">تم إنشاء حساب الإدارة</p>
            <p className="mt-1 text-[12.5px] leading-6 text-ink-mute">
              الخطوة الجاية: فعّل التحقق بخطوتين، وبعدها التهيئة بتتقفل نهائيًا.
            </p>
            <Link href="/admin/mfa?mode=enroll" className="mt-4 block">
              <Button className="w-full">تفعيل التحقق بخطوتين</Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="mt-7 space-y-4 rounded-2xl bg-white p-5" noValidate>
            <div>
              <Label htmlFor="token" required hint="ADMIN_BOOTSTRAP_TOKEN">
                رمز التهيئة
              </Label>
              <Input
                id="token"
                type="password"
                dir="ltr"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="••••••••••••••••"
                required
              />
            </div>
            <FieldError>{error}</FieldError>
            <Button type="submit" className="w-full" loading={loading}>
              إنشاء حساب الإدارة
            </Button>
            <p className="text-[11px] leading-5 text-ink-mute">
              لازم تكون مسجل دخول بالحساب اللي هيبقى أدمن قبل ما تضغط الزر.
            </p>
          </form>
        )}

        <p className="mt-4 text-center text-[12px] text-white/60">
          <Link href="/admin/login" className="hover:text-white/70">
            رجوع لدخول الإدارة
          </Link>
        </p>
      </div>
    </div>
  );
}
