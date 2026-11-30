"use client";

import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { LegalPage } from "@/components/site/legal-page";
import { useApi } from "@/lib/api";
import { supportWhatsappLink } from "@/lib/support-link";

export default function ContactPage() {
  const api = useApi();
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api.getPlatformSettings().then((s) => {
      if (active) setLink(supportWhatsappLink(s.supportWhatsapp, "أهلاً Orderly، عندي سؤال."));
    });
    return () => {
      active = false;
    };
  }, [api]);
  return (
    <LegalPage title="تواصل معانا" updated="نوفمبر 2026">
      <p>أي سؤال عن الحساب أو الطلبات أو الدفع، ابعتلنا على واتساب وهنرد عليك في أقرب وقت.</p>
      {link ? (
        <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-3 text-[14px] font-bold text-white hover:bg-brand-700">
          <MessageCircle className="h-4 w-4" />
          كلّمنا على واتساب
        </a>
      ) : null}
    </LegalPage>
  );
}
