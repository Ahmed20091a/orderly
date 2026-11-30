import Link from "next/link";
import { ACCOUNT_EXISTS } from "@/lib/account-messages";

export function AccountExistsLinks({ error, loginHref }: { error: string; loginHref: string }) {
  if (error !== ACCOUNT_EXISTS) return null;
  return (
    <p className="space-x-3 space-x-reverse text-[12.5px] font-semibold text-brand-700">
      <Link href={loginHref} className="hover:underline">
        سجّل دخول
      </Link>
      <Link href="/forgot-password" className="hover:underline">
        نسيت كلمة السر
      </Link>
    </p>
  );
}
