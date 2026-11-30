"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AuthShell } from "@/components/site/auth-shell";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { updatePasswordSchema } from "@/lib/validation";
import { useToast } from "@/components/ui/toast";

export default function ResetPasswordPage() {
  const api = useApi();
  const router = useRouter();
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const parsed = updatePasswordSchema.safeParse({ password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "كلمة السر غير صالحة");
      return;
    }
    if (password !== confirm) {
      setError("كلمتا السر غير متطابقتين");
      return;
    }
    setLoading(true);
    const result = await api.updatePassword(password, new URLSearchParams(window.location.search).get("code") ?? undefined);
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast.push("تم تحديث كلمة السر", "success");
    router.push("/login");
  }

  return (
    <AuthShell title="كلمة سر جديدة" subtitle="اختار كلمة سر قوية لحسابك.">
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div>
          <Label htmlFor="password" required hint="8 حروف ورقم على الأقل">
            كلمة السر الجديدة
          </Label>
          <Input
            id="password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </div>
        <div>
          <Label htmlFor="confirm" required>
            تأكيد كلمة السر
          </Label>
          <Input
            id="confirm"
            type="password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            required
          />
        </div>
        <FieldError>{error}</FieldError>
        <Button type="submit" className="w-full" size="lg" loading={loading}>
          حفظ كلمة السر
        </Button>
      </form>
    </AuthShell>
  );
}
