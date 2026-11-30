"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { useApi } from "@/lib/api";
import { supportWhatsappLink } from "@/lib/support-link";

export function SupportWhatsapp() {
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
  const ref = useRef<HTMLAnchorElement>(null);
  const [covering, setCovering] = useState(false);

  // on form pages the button steps aside whenever it would sit on top of a field or the submit button
  useEffect(() => {
    if (!onAuthPage) return;
    let raf = 0;
    const check = () => {
      raf = 0;
      const me = ref.current?.getBoundingClientRect();
      if (!me) return;
      const hit = [...document.querySelectorAll("main form input, main form button, main form select, main form textarea, main form a")].some((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.left < me.right + 6 && r.right > me.left - 6 && r.top < me.bottom + 6 && r.bottom > me.top - 6;
      });
      setCovering(hit);
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(check); };
    queue();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    const mo = new MutationObserver(queue);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [onAuthPage, pathname, link]);

  if (!link || pathname.startsWith("/admin") || pathname.startsWith("/s/") || pathname.startsWith("/track/")) return null;
  return (
    <a
      ref={ref}
      href={link}
      tabIndex={covering ? -1 : undefined}
      aria-hidden={covering ? true : undefined}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="كلّم فريق Orderly على واتساب"
      className={`fixed left-5 z-40 ${pathname.startsWith("/dashboard/orders/") ? "bottom-24" : "bottom-5"} flex items-center gap-2 rounded-full bg-[#157f3c] px-4 py-3 text-[13px] font-bold text-white shadow-lift transition ${covering ? "pointer-events-none opacity-0" : ""} hover:scale-[1.03] hover:bg-[#0f6a31]`}
    >
      <MessageCircle className="h-5 w-5" />
      <span className="hidden sm:inline">كلّمنا على واتساب</span>
    </a>
  );
}
