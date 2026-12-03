"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

const GMAIL_COMPOSE = "https://mail.google.com/mail/?view=cm&fs=1&to=";

/**
 * Support-email link that opens a Gmail compose window (prefilled) in a new
 * tab. A plain anchor with target=_blank: popup blockers never stop it,
 * unlike window.open. For people who use a real mail app instead of Gmail
 * web, pair it with <EmailMailtoLink> as the fallback.
 */
export function EmailLink({
  email,
  className,
}: {
  email: string;
  className?: string;
}) {
  return (
    <a
      className={className}
      href={`${GMAIL_COMPOSE}${encodeURIComponent(email)}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      {email}
    </a>
  );
}

/** mailto: fallback for visitors who use a default mail app instead of Gmail web. */
export function EmailMailtoLink({ email, className }: { email: string; className?: string }) {
  return (
    <a className={className} href={`mailto:${email}`}>
      تطبيق البريد
    </a>
  );
}

/** Small copy-address button shown next to the support email. */
export function EmailCopyButton({ email }: { email: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(email);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = email;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "اتنسخ" : "نسخ البريد"}
      title={copied ? "اتنسخ" : "نسخ البريد"}
      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full align-middle text-ink-mute transition hover:bg-slate-100 hover:text-ink"
    >
      {copied ? (
        <Check className="h-4 w-4 text-brand-600" aria-hidden="true" />
      ) : (
        <Copy className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
