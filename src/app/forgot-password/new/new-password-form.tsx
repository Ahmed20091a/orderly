"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { newPasswordSchema } from "@/lib/validation";

export function NewPasswordForm() {
  const api = useApi();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const input = { password, confirm };
    const parsed = newPasswordSchema.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "راجع البيانات");
      return;
    }
    setSaving(true);
    let result;
    try {
      result = await api.setNewPassword(input);
    } catch {
      result = { ok: false as const, error: "حصلت مشكلة في الاتصال، جرب تاني" };
    }
    if (!result.ok) {
      setSaving(false);
      setError(result.error);
      return;
    }
    let audience = "seller";
    try {
      audience = sessionStorage.getItem("orderly.reset.audience") === "customer" ? "customer" : "seller";
      sessionStorage.removeItem("orderly.reset.audience");
    } catch {
      // private mode: fall back to the merchant login
    }
    router.replace(audience === "customer" ? "/account/login?reset=1" : "/login?reset=1");
  }

  return (
    <AuthShell
      title="كلمة سر جديدة"
      subtitle="اختار كلمة سر جديدة لحسابك."
      footer={
        <p>
          <Link href="/forgot-password" className="font-semibold text-brand-700 hover:underline">
            ابدأ من الأول
          </Link>
        </p>
      }
    >
      <form onSubmit={save} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="new-password" required>
            كلمة السر الجديدة
          </Label>
          <Input id="new-password" type="password" dir="ltr" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        <div>
          <Label htmlFor="confirm-password" required>
            تأكيد كلمة السر الجديدة
          </Label>
          <Input id="confirm-password" type="password" dir="ltr" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </div>
        <FieldError>{error}</FieldError>
        <Button type="submit" className="w-full" size="lg" loading={saving}>
          تغيير كلمة السر
        </Button>
      </form>
    </AuthShell>
  );
}
