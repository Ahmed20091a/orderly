"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { useApi } from "@/lib/api";
import { supportWhatsappLink } from "@/lib/support-link";

export function SupportWhatsapp({ inline = false }: { inline?: boolean }) {
  const api = useApi();
  const pathname = usePathname() ?? "";
  const [link, setLink] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.getPlatformSettings().then((s) => {
      if (active) setLink(supportWhatsappLink(s.supportWhatsapp, "أهلاً Orderly، عندي سؤال عن المنصة."));
    });
    return () => {
      active = false;
    };
  }, [api]);

  const onAuthPage = /^\/(login|register|forgot|reset|auth|account\/(login|register))/.test(pathname);
  if (!link || (onAuthPage && !inline) || pathname.startsWith("/admin") || pathname.startsWith("/s/") || pathname.startsWith("/track/")) return null;
  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="كلّم فريق Orderly على واتساب"
      className={`${inline ? "inline-flex w-fit mt-5" : `fixed left-5 z-40 ${pathname.startsWith("/dashboard/orders/") ? "bottom-24" : "bottom-20 sm:bottom-5"}`} flex items-center gap-2 rounded-full bg-[#157f3c] px-4 py-3 text-[13px] font-bold text-white shadow-lift transition hover:scale-[1.03] hover:bg-[#0f6a31]`}
    >
      <MessageCircle className="h-5 w-5" />
      <span className={inline ? "" : "hidden sm:inline"}>كلّمنا على واتساب</span>
    </a>
  );
}
