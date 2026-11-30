"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label } from "@/components/ui/field";
import { useApi } from "@/lib/api";
import { IS_DEMO } from "@/lib/config";

export default function AdminLoginPage() {
  const api = useApi();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const result = await api.signIn(email, password);
    if (!result.ok) {
      setLoading(false);
      setError(result.error);
      return;
    }
    if (!result.data.isAdmin) {
      await api.signOut();
      setLoading(false);
      setError("الحساب ده مش حساب إدارة");
      return;
    }
    setLoading(false);
    router.push("/admin");
  }

  return (
    <div className="grid min-h-screen place-items-center bg-ink px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/10 text-brand-300">
            <ShieldCheck className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-xl font-extrabold text-white">لوحة إدارة Orderly</h1>
          <p className="mt-1 text-[12.5px] text-white/60">
            الدخول مخصص لحساب الإدارة فقط.
          </p>
        </div>

        <form onSubmit={onSubmit} className="mt-7 space-y-4 rounded-2xl bg-white p-5" noValidate>
          <div>
            <Label htmlFor="email" required>
              بريد الإدارة
            </Label>
            <Input
              id="email"
              type="email"
              dir="ltr"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="password" required>
              كلمة السر
            </Label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>
          <FieldError>{error}</FieldError>
          <Button type="submit" className="w-full" loading={loading}>
            دخول الإدارة
          </Button>
        </form>

        <p className="mt-4 text-center text-[12px] text-white/60">
          <Link href="/" className="hover:text-white/70">
            رجوع للموقع
          </Link>
        </p>
      </div>
    </div>
  );
}
