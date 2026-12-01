"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronRight, MessageCircle, Send, StickyNote, X } from "lucide-react";
import { useApi } from "@/lib/api";
import { IS_DEMO } from "@/lib/config";
import { supportWhatsappLink } from "@/lib/support-link";
import { HELP_TOPICS, type HelpTopic } from "@/lib/help";
import { cn } from "@/lib/utils";

type Step = "intro" | "name" | "phone" | "topic" | "hint" | "message" | "thread" | "thanks";

type ThreadMessage = { author: "merchant" | "admin"; label: string | null; body: string; at: string };
type Thread = {
  id: string;
  status: "waiting_support" | "answered" | "closed";
  topic: string;
  name: string;
  messages: ThreadMessage[];
};

type Stored = { id: string; claim: string; name?: string; phone?: string };

const STORAGE_KEY = "orderly.help.v1";
const POLL_MS = 15_000;

/** A short honest answer per topic, shown before connecting to support. */
const TOPIC_HINTS: Record<HelpTopic, { title: string; body: string }> = {
  "طلب جديد": {
    title: "طلباتك بتظهر فين؟",
    body: "أي طلب جديد بيوصل للوحة الطلبات فورًا. من صفحة الطلبات تقدر تشوفه وتغيّر حالته.",
  },
  "حالة طلب": {
    title: "تتبع الطلب",
    body: "كل طلب ليه حالة بتتغيّر من صفحة الطلب، والعميل بيشوفها لحظيًا من رابط التتبع بتاعه.",
  },
  "الشحن والتوصيل": {
    title: "الشحن عندك انت",
    body: "التوصيل بيتم من عندك أو عن طريق شركة الشحن اللي بتتعامل معاها، وحالة التوصيل بتتسجل من الطلب نفسه.",
  },
  "الدفع": {
    title: "الدفع إزاي؟",
    body: "الدفع حاليًا يدوي: إنستاباي، فودافون كاش، أو كاش عند الاستلام. بتسجّل حالة الدفع من صفحة الطلب.",
  },
  "رابط المتجر والمنتجات": {
    title: "رابط متجرك",
    body: "من صفحة المتجر تقدر تفعّل صفحة المتجر المجانية، تضيف منتجاتك، وتنسخ الرابط وتبعته لعملائك.",
  },
  "مشكلة في الحساب": {
    title: "مشاكل الدخول",
    body: "لو مش قادر تدخل حسابك، جرّب «نسيت كلمة السر» من صفحة الدخول. لو المشكلة مستمرة، كلّمنا.",
  },
  "حاجة تانية": {
    title: "محتاجين نعرف أكتر",
    body: "اكتبلنا المشكلة بالتفصيل في الخطوة الجاية وفريق الدعم هيرد عليك.",
  },
};

const INTRO_FAQS = [
  {
    q: "محتاج موقع خاص أو دومين؟",
    a: "لأ. تقدر تبدأ بسجل الطلبات بس، ولو عايز تفعّل صفحة متجر مجانية برابط واحد تبعته لعملائك.",
  },
  {
    q: "العميل محتاج حساب؟",
    a: "لأ. رابط الطلب بيفتح صفحة مستقلة فيها حالة الطلب والإجمالي بدون تسجيل.",
  },
  {
    q: "الدفع إزاي؟",
    a: "في النسخة الأولى الدفع يدوي: إنستاباي، فودافون كاش، أو كاش عند الاستلام.",
  },
];

function readStored(): Stored | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    if (typeof parsed.id === "string" && typeof parsed.claim === "string") return parsed;
  } catch {
    /* corrupted entry: treated as absent */
  }
  return null;
}

export function HelpWidget() {
  const api = useApi();
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("intro");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [topic, setTopic] = useState<HelpTopic | null>(null);
  const [draft, setDraft] = useState("");
  const [stored, setStored] = useState<Stored | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [waLink, setWaLink] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    api.getPlatformSettings().then((s) => {
      if (active) setWaLink(supportWhatsappLink(s.supportWhatsapp, "أهلاً Orderly، عندي سؤال عن المنصة."));
    });
    return () => {
      active = false;
    };
  }, [api]);

  const loadThread = useCallback(async (ticket: Stored, silent: boolean) => {
    if (!silent) setBusy(true);
    try {
      const res = await fetch(`/api/help/${ticket.id}`, { cache: "no-store", headers: { "x-help-claim": ticket.claim } });
      const data = (await res.json()) as { ok?: boolean; ticket?: Thread };
      if (res.status === 404) {
        localStorage.removeItem(STORAGE_KEY);
        setStored(null);
        setThread(null);
        setStep("intro");
        return;
      }
      if (!res.ok || !data.ticket) {
        if (!silent) setError("تعذر تحميل المحادثة، جرب تاني");
        return;
      }
      setThread(data.ticket);
      setError("");
    } catch {
      if (!silent) setError("حصلت مشكلة في الاتصال، جرب تاني");
    } finally {
      if (!silent) setBusy(false);
    }
  }, []);

  // Poll the open ticket while the panel is showing the thread.
  useEffect(() => {
    if (!open || !stored || step !== "thread") return;
    loadThread(stored, true);
    const timer = setInterval(() => loadThread(stored, true), POLL_MS);
    return () => clearInterval(timer);
  }, [open, stored, step, loadThread]);

  // Keep the newest message visible.
  useEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [thread, step]);

  const onAuthPage = /^\/(login|register|forgot|reset|auth|account\/(login|register))/.test(pathname);
  if (IS_DEMO || (onAuthPage && !open) || pathname.startsWith("/admin") || pathname.startsWith("/s/") || pathname.startsWith("/track/")) {
    return null;
  }

  function openPanel() {
    const existing = readStored();
    setStored(existing);
    if (existing) {
      if (existing.name) setName(existing.name);
      if (existing.phone) setPhone(existing.phone);
      setStep("thread");
      setOpen(true);
      loadThread(existing, false);
    } else {
      setStep("intro");
      setOpen(true);
    }
  }

  function resetConversation() {
    localStorage.removeItem(STORAGE_KEY);
    setStored(null);
    setThread(null);
    setTopic(null);
    setDraft("");
    setError("");
    setStep("name");
  }

  async function openTicket() {
    if (!topic) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/help", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, topic, message: draft }),
      });
      const data = (await res.json()) as { ok?: boolean; id?: string; claim?: string; error?: string };
      if (!res.ok || !data.id || !data.claim) {
        setError(data.error ?? "تعذر إرسال الرسالة، جرب تاني");
        return;
      }
      const ticket: Stored = { id: data.id, claim: data.claim, name, phone };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(ticket));
      setStored(ticket);
      setDraft("");
      setStep("thread");
      await loadThread(ticket, true);
    } catch {
      setError("حصلت مشكلة في الاتصال، جرب تاني");
    } finally {
      setBusy(false);
    }
  }

  async function sendMessage() {
    if (!stored) return;
    const message = draft.trim();
    if (!message) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/help/${stored.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claim: stored.claim, message }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error ?? "تعذر إرسال الرسالة، جرب تاني");
        return;
      }
      setDraft("");
      await loadThread(stored, true);
    } catch {
      setError("حصلت مشكلة في الاتصال، جرب تاني");
    } finally {
      setBusy(false);
    }
  }

  const backStep: Partial<Record<Step, Step>> = { name: "intro", phone: "name", topic: "phone", hint: "topic", message: "hint" };
  const stepTitle: Record<Step, string> = {
    intro: "دعم Orderly",
    name: "دعم Orderly",
    phone: "دعم Orderly",
    topic: "دعم Orderly",
    hint: "قبل ما نكلم الدعم",
    message: "رسالتك للدعم",
    thread: "محادثتك مع الدعم",
    thanks: "دعم Orderly",
  };

  const canContinueName = name.trim().length >= 2;
  const digits = phone.replace(/[^0-9+]/g, "");
  const canContinuePhone = digits.length >= 8 && digits.length <= 20;
  const canSendDraft = draft.trim().length >= 2;

  const statusLine =
    thread?.status === "answered"
      ? "فريق الدعم رد عليك."
      : thread?.status === "closed"
        ? "المحادثة دي اتقفلت."
        : "رسالتك وصلت. فريق الدعم هيرد عليك هنا.";

  return (
    <>
      {open && (
        <button
          type="button"
          aria-label="إغلاق الدعم"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-ink/30 sm:hidden"
        />
      )}

      {open ? (
        <div
          role="dialog"
          aria-label="دعم Orderly"
          className="fixed inset-x-0 bottom-0 z-50 sm:inset-x-auto sm:left-5 sm:bottom-24 sm:w-[380px]"
        >
          <div className="flex max-h-[85dvh] flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-lift sm:max-h-[70vh] sm:rounded-2xl">
            {/* Header */}
            <div className="flex items-center gap-2 border-b border-slate-100 bg-white px-4 py-3">
              {backStep[step] ? (
                <button
                  type="button"
                  onClick={() => setStep(backStep[step]!)}
                  aria-label="رجوع"
                  className="rounded-lg p-1 text-ink-mute transition hover:bg-slate-100 hover:text-ink"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              ) : (
                <MessageCircle className="h-5 w-5 text-brand-600" />
              )}
              <p className="flex-1 text-sm font-bold text-ink">{stepTitle[step]}</p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="إغلاق"
                className="rounded-lg p-1 text-ink-mute transition hover:bg-slate-100 hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
              {step === "intro" && (
                <div className="space-y-4">
                  <p className="text-[13.5px] leading-7 text-ink-soft">أهلاً! محتاج مساعدة؟ جرّب إجابة سريعة من دول، أو كلّم فريق الدعم على طول.</p>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {INTRO_FAQS.map((faq) => (
                      <details key={faq.q} className="group px-3.5 py-3">
                        <summary className="cursor-pointer list-none text-[13px] font-bold text-ink">{faq.q}</summary>
                        <p className="mt-1.5 text-[13px] leading-6 text-ink-mute">{faq.a}</p>
                      </details>
                    ))}
                  </div>
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setStep("name")}
                      className="btn-shine w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white shadow-[0_10px_24px_-12px_rgba(13,150,104,.9)] transition hover:bg-brand-700"
                    >
                      كلّم الدعم
                    </button>
                    {waLink && (
                      <a
                        href={waLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-center text-[13px] font-bold text-ink transition hover:bg-slate-50"
                      >
                        أو كلّمنا على واتساب
                      </a>
                    )}
                  </div>
                </div>
              )}

              {step === "name" && (
                <div className="space-y-3">
                  <label htmlFor="help-name" className="block text-sm font-bold text-ink">اسمك إيه؟</label>
                  <input
                    id="help-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={80}
                    autoComplete="name"
                    placeholder="اكتب اسمك"
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-ink placeholder:text-ink-mute focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                  />
                  <button
                    type="button"
                    disabled={!canContinueName}
                    onClick={() => setStep("phone")}
                    className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    كمّل
                  </button>
                </div>
              )}

              {step === "phone" && (
                <div className="space-y-3">
                  <label htmlFor="help-phone" className="block text-sm font-bold text-ink">رقم تليفونك؟</label>
                  <input
                    id="help-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    maxLength={20}
                    inputMode="tel"
                    autoComplete="tel"
                    dir="ltr"
                    placeholder="01xxxxxxxxx"
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-left text-sm text-ink placeholder:text-ink-mute focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                  />
                  <p className="text-[12px] leading-5 text-ink-mute">عشان نقدر نرد عليك لو المحادثة اتقفلت.</p>
                  <button
                    type="button"
                    disabled={!canContinuePhone}
                    onClick={() => setStep("topic")}
                    className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    كمّل
                  </button>
                </div>
              )}

              {step === "topic" && (
                <div className="space-y-3">
                  <p className="text-sm font-bold text-ink">المشكلة في إيه؟</p>
                  <div className="grid gap-2">
                    {HELP_TOPICS.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setTopic(t);
                          setStep("hint");
                        }}
                        className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-start text-[13px] font-semibold text-ink transition hover:border-brand-300 hover:bg-brand-50"
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {step === "hint" && topic && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3.5">
                    <p className="text-[13px] font-bold text-brand-800">{TOPIC_HINTS[topic].title}</p>
                    <p className="mt-1 text-[13px] leading-6 text-brand-800/80">{TOPIC_HINTS[topic].body}</p>
                  </div>
                  <p className="text-[13px] font-semibold text-ink">ده حل المشكلة؟</p>
                  <div className="grid gap-2">
                    <button
                      type="button"
                      onClick={() => setStep("thanks")}
                      className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-ink transition hover:bg-slate-50"
                    >
                      أيوه، اتحلّت
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep("message")}
                      className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-brand-700"
                    >
                      لأ، كلّم الدعم
                    </button>
                  </div>
                </div>
              )}

              {step === "message" && (
                <div className="space-y-3">
                  <label htmlFor="help-message" className="block text-sm font-bold text-ink">اكتب رسالتك</label>
                  <textarea
                    id="help-message"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={2000}
                    rows={4}
                    placeholder="اشرح المشكلة بالتفصيل..."
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-6 text-ink placeholder:text-ink-mute focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                  />
                  {error && <p className="text-[12.5px] font-semibold text-rose-600">{error}</p>}
                  <button
                    type="button"
                    disabled={!canSendDraft || busy}
                    onClick={openTicket}
                    className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {busy ? "بنبعت..." : "ابعت للدعم"}
                  </button>
                </div>
              )}

              {step === "thanks" && (
                <div className="space-y-4 py-6 text-center">
                  <p className="text-sm font-bold text-ink">جميل!</p>
                  <p className="text-[13px] leading-6 text-ink-mute">لو احتجتنا في أي وقت إحنا هنا.</p>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-ink transition hover:bg-slate-50"
                  >
                    قفل
                  </button>
                </div>
              )}

              {step === "thread" && (
                <div className="space-y-3">
                  <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[12.5px] leading-6 text-ink-soft">{statusLine}</p>
                  {thread?.messages.map((m, i) => (
                    <div key={i} className={cn("flex", m.author === "merchant" ? "justify-start" : "justify-end")}>
                      <div
                        className={cn(
                          "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-6",
                          m.author === "merchant" ? "rounded-br-md bg-slate-100 text-ink" : "rounded-bl-md bg-brand-600 text-white",
                        )}
                      >
                        {m.author === "admin" && (
                          <p className="mb-0.5 text-[11px] font-bold text-white/80">{m.label ?? "فريق الدعم"}</p>
                        )}
                        <p className="whitespace-pre-wrap">{m.body}</p>
                      </div>
                    </div>
                  ))}
                  {!thread && !error && <p className="py-6 text-center text-[13px] text-ink-mute">بنحمّل المحادثة...</p>}
                  {error && <p className="text-[12.5px] font-semibold text-rose-600">{error}</p>}
                  {thread?.status === "closed" ? (
                    <button
                      type="button"
                      onClick={resetConversation}
                      className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-brand-700"
                    >
                      افتح محادثة جديدة
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={resetConversation}
                      className="mx-auto flex items-center gap-1.5 text-[12px] font-semibold text-ink-mute transition hover:text-ink"
                    >
                      <StickyNote className="h-3.5 w-3.5" />
                      محادثة جديدة
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Composer: fixed at the panel bottom, outside the scroll area */}
            {step === "thread" && thread?.status !== "closed" && (
              <div className="border-t border-slate-100 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <div className="flex items-end gap-2">
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={2000}
                    rows={1}
                    aria-label="اكتب رسالتك"
                    placeholder="اكتب رسالتك..."
                    className="max-h-28 flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-6 text-ink placeholder:text-ink-mute focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                  />
                  <button
                    type="button"
                    onClick={sendMessage}
                    disabled={!draft.trim() || busy}
                    aria-label="إرسال"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <Send className="h-4.5 w-4.5 -scale-x-100" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={openPanel}
          aria-label="افتح محادثة الدعم"
          className={`fixed left-5 z-40 ${pathname.startsWith("/dashboard/orders/") ? "bottom-24" : "bottom-5"} flex items-center gap-2 rounded-full bg-[#157f3c] px-4 py-3 text-[13px] font-bold text-white shadow-lift transition hover:scale-[1.03] hover:bg-[#0f6a31]`}
        >
          <MessageCircle className="h-5 w-5" />
          <span className="hidden sm:inline">مساعدة</span>
        </button>
      )}
    </>
  );
}
