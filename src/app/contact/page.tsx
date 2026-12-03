"use client";

import { useEffect, useState } from "react";
import { Mail, MessageCircle, MessagesSquare } from "lucide-react";
import { EmailCopyButton } from "@/components/site/email-link";
import { LegalPage, Section } from "@/components/site/legal-page";
import { useApi } from "@/lib/api";
import { supportWhatsappLink } from "@/lib/support-link";

const SUPPORT_EMAIL = "orderlyeg.app@gmail.com";

const card = "flex min-h-[120px] flex-col items-start gap-2 rounded-2xl border border-slate-200 bg-white p-4 text-start transition hover:border-brand-300 hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600";

function openHelpChat() {
  const button = document.querySelector<HTMLButtonElement>('button[aria-label="افتح محادثة الدعم"]');
  button?.click();
}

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
    <LegalPage title="تواصل معانا" updated="ديسمبر 2026">
      <p>اختار الطريقة الأسهل ليك. بنرد بالترتيب، وفريقنا صغير، فممكن الرد ياخد وقت. مش بنضمن مدة محددة للرد.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className={card}>
            <MessageCircle className="h-5 w-5 text-brand-700" aria-hidden="true" />
            <span className="text-[15px] font-bold text-ink">واتساب</span>
            <span className="text-[13px] leading-6 text-ink-soft">ابعتلنا رسالة على واتساب.</span>
          </a>
        ) : null}
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          onClick={(e) => {
            const w = window.open(
              `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(SUPPORT_EMAIL)}`,
              "_blank",
              "noopener,noreferrer"
            );
            if (w) e.preventDefault();
          }}
          className={card}
        >
          <Mail className="h-5 w-5 text-brand-700" aria-hidden="true" />
          <span className="text-[15px] font-bold text-ink">البريد الإلكتروني</span>
          <span dir="ltr" className="inline-flex items-center gap-1 text-[13px] leading-6 text-ink-soft">
            {SUPPORT_EMAIL}
            <span
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            >
              <EmailCopyButton email={SUPPORT_EMAIL} />
            </span>
          </span>
        </a>
        <button type="button" onClick={openHelpChat} className={card}>
          <MessagesSquare className="h-5 w-5 text-brand-700" aria-hidden="true" />
          <span className="text-[15px] font-bold text-ink">رسالة من الموقع</span>
          <span className="text-[13px] leading-6 text-ink-soft">افتح المحادثة واكتب مشكلتك، وهتلاقي ردنا هنا لما نرد.</span>
        </button>
      </div>
      <Section title="لو عايز تسأل عن حاجة معينة">
        <p>اكتب اسم المتجر أو رقم الطلب لو السؤال عن طلب، وحط الرقم اللي تحب نكلمك عليه. ده بيوفر علينا ذهاب وإياب.</p>
        <p>متبعتش كلمة السر ولا أكواد التحقق لأي حد، حتى لو قال إنه من Orderly. مش بنطلبها منك أبدًا.</p>
      </Section>
      <Section title="طلبات الخصوصية">
        <p>لتعديل بياناتك أو مسح حسابك، ابعتلنا من نفس البريد المسجل بيه الحساب. التفاصيل في صفحة الخصوصية.</p>
      </Section>
    </LegalPage>
  );
}
