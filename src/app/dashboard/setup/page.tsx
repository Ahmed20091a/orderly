"use client";

import { SetupCard } from "@/components/dashboard/setup-card";
import { StoreLinkCard } from "@/components/dashboard/store-link-card";

export default function SetupPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-extrabold text-ink">إعداد المتجر</h1>
        <p className="mt-1 text-[13px] leading-6 text-ink-mute">خطوات قصيرة تجهّز مصدر طلباتك ورابط متجرك. تقدر تكملها بعدين.</p>
      </div>
      <SetupCard />
      <StoreLinkCard />
    </div>
  );
}
