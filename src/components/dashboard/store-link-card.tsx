"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Copy, ExternalLink, MessageCircle, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import type { StoreSettings } from "@/lib/types";

/**
 * The main way orders arrive: customers order from the store page and the seller reviews them.
 * Manual entry stays available, but as a small secondary action elsewhere.
 */
export function StoreLinkCard() {
  const api = useApi();
  const toast = useToast();
  const [store, setStore] = useState<StoreSettings | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    let active = true;
    api.getStoreSettings().then((r) => {
      if (!active) return;
      if (r.ok) setStore(r.data);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [api]);

  if (!loaded) return <div className="surface h-[104px] animate-pulse" aria-hidden />;

  const ready = Boolean(store?.slug);
  const link = ready ? `${origin}/s/${store!.slug}` : "";
  const share = ready ? `https://wa.me/?text=${encodeURIComponent(`اطلب من متجرنا: ${link}`)}` : "";

  return (
    <section className="surface p-5" aria-labelledby="store-link-title">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
            <Store className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 id="store-link-title" className="text-[14px] font-extrabold text-ink">
              رابط متجرك
            </h2>
            {ready ? (
              <p dir="ltr" className="mt-0.5 truncate text-start text-[12.5px] text-ink-mute">
                {link.replace(/^https?:\/\//, "")}
              </p>
            ) : (
              <p className="mt-0.5 text-[12.5px] leading-6 text-ink-mute">
                اضبط رابط المتجر وضيف منتجاتك، وبعدها العملاء يطلبوا بنفسهم وانت تراجع.
              </p>
            )}
            {ready && !store!.open ? <p className="mt-0.5 text-[12px] font-semibold text-amber-700">المتجر مقفول دلوقتي، العملاء مش هيقدروا يطلبوا.</p> : null}
          </div>
        </div>
        {ready ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigator.clipboard?.writeText(link).then(() => toast.push("تم نسخ الرابط", "success"))}
            >
              <Copy className="h-4 w-4" />
              نسخ
            </Button>
            <a href={share} target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm">
                <MessageCircle className="h-4 w-4" />
                مشاركة على واتساب
              </Button>
            </a>
            <a href={`/s/${store!.slug}`} target="_blank" rel="noopener noreferrer">
              <Button size="sm">
                <ExternalLink className="h-4 w-4" />
                افتح المتجر
              </Button>
            </a>
          </div>
        ) : (
          <Link href="/dashboard/store">
            <Button size="sm">
              جهّز المتجر
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
        )}
      </div>
    </section>
  );
}
