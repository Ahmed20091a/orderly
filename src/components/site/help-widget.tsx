"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Bot, MessageCircle, RotateCcw, Send, X } from "lucide-react";
import { useApi } from "@/lib/api";
import { IS_DEMO } from "@/lib/config";
import { supportWhatsappLink } from "@/lib/support-link";
import { HELP_TOPICS, cleanHelpName, cleanHelpPhone, type HelpTopic } from "@/lib/help";
import { cn } from "@/lib/utils";

type ChatMsg = {
  id: string;
  kind: "bot" | "user" | "support";
  label?: string | null;
  body: string;
  at: number;
  chips?: boolean;
  pending?: boolean;
};

type Stored = { id: string; claim: string; name?: string; phone?: string };

type ServerMessage = { author: "merchant" | "admin" | "assistant"; label: string | null; body: string; at: string };
type ServerThread = {
  id: string;
  status: "waiting_support" | "answered" | "closed";
  messages: ServerMessage[];
};

const TICKET_KEY = "orderly.help.v1";
const CHAT_KEY = "orderly.help.chat.v1";
const POLL_MS = 15_000;
const TYPING_MS = 1000;
const DEFAULT_TOPIC: HelpTopic = "حاجة تانية";

/** Short honest answers the bot posts inline when a quick option is tapped. */
const TOPIC_ANSWERS: Record<HelpTopic, string> = {
  "طلب جديد": "أي طلب جديد بيوصل للوحة الطلبات فورًا، ومن صفحة الطلبات تقدر تشوفه وتغيّر حالته.",
  "حالة طلب": "كل طلب ليه حالة بتتغيّر من صفحة الطلب، والعميل بيشوفها لحظيًا من رابط التتبع بتاعه.",
  "الشحن والتوصيل": "التوصيل بيتم من عندك أو عن طريق شركة الشحن اللي بتتعامل معاها، وحالة التوصيل بتتسجل من الطلب نفسه.",
  "الدفع": "الدفع حاليًا يدوي: إنستاباي، فودافون كاش، أو كاش عند الاستلام، وبتسجّل حالة الدفع من صفحة الطلب.",
  "رابط المتجر والمنتجات": "من صفحة المتجر تقدر تفعّل صفحة المتجر المجانية، تضيف منتجاتك، وتنسخ الرابط وتبعته لعملائك.",
  "مشكلة في الحساب": "لو مش قادر تدخل حسابك، جرّب «نسيت كلمة السر» من صفحة الدخول. لو المشكلة مستمرة، فريق الدعم هيساعدك.",
  "حاجة تانية": "اكتب سؤالك أو مشكلتك بالتفصيل هنا وفريق الدعم هيرد عليك.",
};

const FOLLOW_UP = "لو لسه محتاج مساعدة، اكتب رسالتك هنا وفريق الدعم هيرد عليك.";
const GREETING = "أهلاً بيك في دعم Orderly 👋 اختار موضوع من دول ورد عليك فورًا، أو اكتب سؤالك على طول وفريق الدعم هيتابعه.";

let seq = 0;
const nextId = () => `m${Date.now()}-${seq++}`;
const botMsg = (body: string, chips = false): ChatMsg => ({ id: nextId(), kind: "bot", body, at: Date.now(), chips });
const userMsg = (body: string, pending = false): ChatMsg => ({ id: nextId(), kind: "user", body, at: Date.now(), pending });

function readTicket(): Stored | null {
  try {
    const raw = localStorage.getItem(TICKET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored;
    if (typeof parsed.id === "string" && typeof parsed.claim === "string") return parsed;
  } catch {
    /* corrupted entry: treated as absent */
  }
  return null;
}

function readLocalChat(): ChatMsg[] {
  try {
    const raw = localStorage.getItem(CHAT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatMsg[];
    if (!Array.isArray(parsed)) return [];
    // Pending (never-delivered) user messages are not restored.
    return parsed.filter((m) => !m.pending && typeof m.body === "string" && typeof m.at === "number").slice(-60);
  } catch {
    return [];
  }
}

function dayLabel(at: number): string {
  const d = new Date(at);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "اليوم";
  if (d.toDateString() === yesterday.toDateString()) return "أمس";
  return d.toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" });
}

function fmtTime(at: number): string {
  const d = new Date(at);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" });
  if (sameDay) return time;
  return `${d.toLocaleDateString("ar-EG", { day: "numeric", month: "short" })} ${time}`;
}

export function HelpWidget() {
  const api = useApi();
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const [ticket, setTicket] = useState<Stored | null>(null);
  const [local, setLocal] = useState<ChatMsg[]>([]);
  const [server, setServer] = useState<ServerThread | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [awaiting, setAwaiting] = useState<"name" | "phone" | null>(null);
  const [pendingName, setPendingName] = useState("");
  const [waLink, setWaLink] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [unread, setUnread] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  function growComposer() {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setTicket(readTicket());
  }, []);

  // While the panel is closed, check once a minute for staff replies and badge the launcher.
  useEffect(() => {
    if (!ticket || open) return;
    let active = true;
    const check = async () => {
      try {
        const res = await fetch(`/api/help/${ticket.id}`, { cache: "no-store", headers: { "x-help-claim": ticket.claim } });
        const data = (await res.json()) as { ticket?: ServerThread };
        if (!active || !data.ticket) return;
        const seen = Number(localStorage.getItem("orderly.help.seen") ?? 0);
        setUnread(data.ticket.messages.filter((m) => m.author === "admin" && Date.parse(m.at) > seen).length);
      } catch {
        /* stay silent while closed */
      }
    };
    check();
    const timer = setInterval(check, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [ticket, open]);

  useEffect(() => {
    let active = true;
    api.getPlatformSettings().then((s) => {
      if (active) setWaLink(supportWhatsappLink(s.supportWhatsapp, "أهلاً Orderly، عندي سؤال عن المنصة."));
    });
    return () => {
      active = false;
    };
  }, [api]);

  // Persist the local (bot + setup) segment so the conversation survives reloads.
  useEffect(() => {
    try {
      localStorage.setItem(CHAT_KEY, JSON.stringify(local.filter((m) => !m.pending).slice(-60)));
    } catch {
      /* private mode: chat just is not persisted */
    }
  }, [local]);

  const loadThread = useCallback(async (t: Stored, silent: boolean) => {
    try {
      const res = await fetch(`/api/help/${t.id}`, { cache: "no-store", headers: { "x-help-claim": t.claim } });
      const data = (await res.json()) as { ok?: boolean; ticket?: ServerThread };
      if (res.status === 404) {
        localStorage.removeItem(TICKET_KEY);
        localStorage.removeItem(CHAT_KEY);
        setTicket(null);
        setServer(null);
        setClosed(false);
        setLocal([botMsg(GREETING, true)]);
        return;
      }
      if (!res.ok || !data.ticket) {
        if (!silent) setLocal((l) => [...l, botMsg("تعذر تحميل المحادثة، جرب تاني.")]);
        return;
      }
      setServer(data.ticket);
      setClosed(data.ticket.status === "closed");
      // Server copies replace optimistic local bubbles.
      setLocal((l) => l.filter((m) => !m.pending));
    } catch {
      if (!silent) setLocal((l) => [...l, botMsg("حصلت مشكلة في الاتصال، جرب تاني.")]);
    }
  }, []);

  // Poll while the panel is open and a ticket exists.
  useEffect(() => {
    if (!open || !ticket) return;
    loadThread(ticket, true);
    const timer = setInterval(() => loadThread(ticket, true), POLL_MS);
    return () => clearInterval(timer);
  }, [open, ticket, loadThread]);

  // When support first joins, the thread says who the visitor is talking to (stable per conversation).
  const staffLabel = (server?.messages ?? []).find((m) => m.author !== "merchant" && m.label)?.label ?? null;

  // Merged thread: local bot/setup messages + server conversation, oldest first.
  const messages: ChatMsg[] = [
    ...local,
    ...(server?.messages ?? []).map((m): ChatMsg => {
      const at = Date.parse(m.at);
      return {
        id: `s-${m.at}-${m.body.length}`,
        kind: m.author === "merchant" ? "user" : "support",
        label: m.label,
        body: m.body,
        at: Number.isNaN(at) ? Date.now() : at,
      };
    }),
  ].sort((a, b) => a.at - b.at);

  if (staffLabel) {
    const firstStaff = messages.find((m) => m.kind === "support");
    if (firstStaff) {
      messages.splice(messages.indexOf(firstStaff), 0, {
        id: `takeover-${staffLabel}`,
        kind: "bot",
        body: `أنت بتتكلم مع ${staffLabel} من دعم المنصة.`,
        at: firstStaff.at - 1,
      });
    }
  }

  useEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages.length, typing, open]);

  useEffect(() => () => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
  }, []);

  const onAuthPage = /^\/(login|register|forgot|reset|auth|account\/(login|register))/.test(pathname);
  if (IS_DEMO || (onAuthPage && !open) || pathname.startsWith("/admin") || pathname.startsWith("/s/") || pathname.startsWith("/track/")) {
    return null;
  }

  function botReply(body: string, chips = false) {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) {
      setLocal((l) => [...l, botMsg(body, chips)]);
      return;
    }
    setTyping(true);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      setTyping(false);
      setLocal((l) => [...l, botMsg(body, chips)]);
    }, TYPING_MS);
  }

  function openPanel() {
    const t = readTicket();
    setTicket(t);
    setUnread(0);
    try {
      localStorage.setItem("orderly.help.seen", String(Date.now()));
    } catch {
      /* non-critical */
    }
    let chat = readLocalChat();
    if (chat.length === 0 && !t) {
      chat = [botMsg(GREETING, true)];
    }
    if (t?.name) setPendingName(t.name);
    setLocal(chat);
    setOpen(true);
    requestAnimationFrame(() => composerRef.current?.focus());
    if (t) loadThread(t, true);
  }

  function resetConversation() {
    localStorage.removeItem(TICKET_KEY);
    localStorage.removeItem(CHAT_KEY);
    setTicket(null);
    setServer(null);
    setClosed(false);
    setAwaiting(null);
    setPendingName("");
    setDraft("");
    setLocal([botMsg(GREETING, true)]);
  }

  function tapTopic(topic: HelpTopic) {
    setLocal((l) => [...l, userMsg(topic)]);
    botReply(`${TOPIC_ANSWERS[topic]}\n\n${FOLLOW_UP}`, true);
  }

  async function createTicket(name: string, phone: string, firstMessage: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/help", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, topic: DEFAULT_TOPIC, message: firstMessage }),
      });
      const data = (await res.json()) as { ok?: boolean; id?: string; claim?: string; error?: string };
      if (!res.ok || !data.id || !data.claim) {
        setLocal((l) => l.filter((m) => !m.pending));
        botReply(data.error ?? "تعذر إرسال الرسالة، جرب تاني.");
        return;
      }
      const t: Stored = { id: data.id, claim: data.claim, name, phone };
      localStorage.setItem(TICKET_KEY, JSON.stringify(t));
      setTicket(t);
      botReply(`تمام يا ${name}! رسالتك بقت مع فريق الدعم وهيردو عليك هنا في المحادثة دي.`);
      await loadThread(t, true);
    } catch {
      setLocal((l) => l.filter((m) => !m.pending));
      botReply("حصلت مشكلة في الاتصال، جرب تاني.");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    requestAnimationFrame(() => {
      const el = composerRef.current;
      if (el) el.style.height = "";
    });

    // Answering the bot's name/phone questions, chat-style.
    if (awaiting === "name") {
      const name = cleanHelpName(text);
      setLocal((l) => [...l, userMsg(text)]);
      if (!name) {
        botReply("اكتب اسم صحيح (حرفين على الأقل).");
        return;
      }
      setPendingName(name);
      setAwaiting("phone");
      botReply("تشرفنا! ورقم تليفونك؟ عشان نقدر نرد عليك لو المحادثة اتقفلت.");
      return;
    }
    if (awaiting === "phone") {
      const phone = cleanHelpPhone(text);
      setLocal((l) => [...l, userMsg(text)]);
      if (!phone) {
        botReply("اكتب رقم تليفون صحيح (٨ أرقام على الأقل).");
        return;
      }
      setAwaiting(null);
      const pending = local.filter((m) => m.pending).map((m) => m.body);
      const first = pending[pending.length - 1] ?? "محتاج مساعدة من فريق الدعم.";
      await createTicket(pendingName || ticket?.name || "زائر", phone, first);
      return;
    }

    // A normal message.
    if (!ticket) {
      // No ticket yet: hold this as the first support message and collect name/phone in the chat.
      setLocal((l) => [...l, userMsg(text, true)]);
      const knownName = pendingName.trim();
      if (knownName) {
        setAwaiting("phone");
        botReply("حاضر! قبل ما أوصل رسالتك للدعم: رقم تليفونك؟");
      } else {
        setAwaiting("name");
        botReply("حاضر! قبل ما أوصل رسالتك لفريق الدعم: اسمك إيه؟");
      }
      return;
    }

    setLocal((l) => [...l, userMsg(text, true)]);
    setBusy(true);
    try {
      const res = await fetch(`/api/help/${ticket.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claim: ticket.claim, message: text }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setLocal((l) => l.filter((m) => !m.pending));
        botReply(data.error ?? "تعذر إرسال الرسالة، جرب تاني.");
        return;
      }
      await loadThread(ticket, true);
    } catch {
      setLocal((l) => l.filter((m) => !m.pending));
      botReply("حصلت مشكلة في الاتصال، جرب تاني.");
    } finally {
      setBusy(false);
    }
  }

  const chipsRow = waLink ? (
    <div className="flex flex-wrap gap-1.5">
      {HELP_TOPICS.map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => tapTopic(t)}
          disabled={typing}
          className="rounded-full border border-brand-300 bg-brand-50 px-3 py-1.5 text-[12px] font-semibold text-brand-700 transition hover:bg-brand-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t}
        </button>
      ))}
      <a
        href={waLink}
        target="_blank"
        rel="noopener noreferrer"
        title="بيفتح واتساب في صفحة جديدة بره الموقع"
        className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-[12px] font-semibold text-ink transition hover:bg-slate-50"
      >
        <MessageCircle className="h-3.5 w-3.5" />
        كلّمنا على واتساب (بيفتح واتساب)
      </a>
    </div>
  ) : (
    <div className="flex flex-wrap gap-1.5">
      {HELP_TOPICS.map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => tapTopic(t)}
          disabled={typing}
          className="rounded-full border border-brand-300 bg-brand-50 px-3 py-1.5 text-[12px] font-semibold text-brand-700 transition hover:bg-brand-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t}
        </button>
      ))}
    </div>
  );

  return (
    <>
      {open ? (
        <div
          role="dialog"
          aria-label="دعم Orderly"
          className="fixed bottom-3 left-3 z-50 w-[min(80vw,320px)] sm:bottom-24 sm:left-5 sm:w-[380px]"
        >
          <div className="flex h-[min(85dvh,620px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_20px_48px_-16px_rgba(15,23,42,.30),0_6px_18px_-8px_rgba(15,23,42,.16)] sm:h-[min(600px,80vh)]">
            {/* Header */}
            <div className="flex items-center gap-2 border-b border-slate-100 bg-white px-4 py-3">
              <MessageCircle className="h-5 w-5 text-brand-600" />
              <p className="flex-1 text-sm font-bold text-ink">دعم Orderly</p>
              {ticket && (
                <button
                  type="button"
                  onClick={resetConversation}
                  aria-label="محادثة جديدة"
                  title="محادثة جديدة"
                  className="rounded-lg p-1 text-ink-mute transition hover:bg-slate-100 hover:text-ink"
                >
                  <RotateCcw className="h-4.5 w-4.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="إغلاق"
                className="rounded-lg p-1 text-ink-mute transition hover:bg-slate-100 hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Conversation */}
            <div ref={scrollRef} role="log" aria-live="polite" aria-label="رسائل المحادثة" className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4">
              {messages.map((m, i) => {
                const day = dayLabel(m.at);
                const showDivider = i === 0 || dayLabel(messages[i - 1].at) !== day;
                return (
                <div key={m.id} className="contents">
                {showDivider && (
                  <div className="flex items-center gap-2 py-1" aria-hidden>
                    <span className="h-px flex-1 bg-slate-200" />
                    <span className="text-[10.5px] font-semibold text-ink-mute">{day}</span>
                    <span className="h-px flex-1 bg-slate-200" />
                  </div>
                )}
                <div className={cn("flex", m.kind === "user" ? "justify-start" : "justify-end")}>
                  <div className="max-w-[85%] space-y-1.5">
                    <div
                      className={cn(
                        "rounded-2xl px-3.5 py-2.5 text-[13px] leading-6",
                        m.kind === "user" && "rounded-br-md bg-brand-600 text-white",
                        m.kind === "bot" && "rounded-bl-md bg-slate-100 text-ink",
                        m.kind === "support" && "rounded-bl-md border border-brand-200 bg-brand-50 text-ink",
                        m.pending && "opacity-70",
                      )}
                    >
                      {m.kind === "bot" && (
                        <p className="mb-0.5 flex items-center gap-1 text-[11px] font-bold text-ink-mute">
                          <Bot className="h-3.5 w-3.5" />
رد آلي
                        </p>
                      )}
                      {m.kind === "support" && (
                        <p className="mb-0.5 text-[11px] font-bold text-brand-700">{m.label ?? "فريق الدعم"}</p>
                      )}
                      <p className="whitespace-pre-wrap">{m.body}</p>
                      <p className={cn("mt-1 text-[10.5px]", m.kind === "user" ? "text-white/70" : "text-ink-mute")}>
                        {fmtTime(m.at)}
                      </p>
                    </div>
                    {m.kind === "bot" && m.chips && chipsRow}
                  </div>
                </div>
                </div>
                );
              })}

              {typing && (
                <div className="flex justify-end">
                  <div className="rounded-2xl rounded-bl-md bg-slate-100 px-4 py-3" aria-label="المساعد بيكتب">
                    <span className="flex gap-1" aria-hidden>
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-mute [animation-delay:-0.3s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-mute [animation-delay:-0.15s]" />
                      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-mute" />
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Composer: fixed at the panel bottom, outside the scroll area */}
            {closed ? (
              <div className="border-t border-slate-100 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={resetConversation}
                  className="w-full rounded-xl bg-brand-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-brand-700"
                >
                  افتح محادثة جديدة
                </button>
              </div>
            ) : (
              <div className="border-t border-slate-100 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <div className="flex items-end gap-2">
                  <textarea
                    ref={composerRef}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      growComposer();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(min-width: 640px)").matches) {
                        e.preventDefault();
                        send();
                      }
                    }}
                    maxLength={2000}
                    rows={2}
                    aria-label="اكتب رسالتك"
                    placeholder={awaiting === "name" ? "اكتب اسمك..." : awaiting === "phone" ? "اكتب رقم تليفونك..." : "اكتب رسالتك..."}
                    className="max-h-[140px] min-h-[56px] flex-1 resize-none rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-[16px] leading-6 text-ink placeholder:text-ink-mute focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                  />
                  <button
                    type="button"
                    onClick={send}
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
          {unread > 0 && (
            <span
              aria-label={`عندك ${unread} ${unread === 1 ? "رسالة" : "رسائل"} جديدة من الدعم`}
              className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-rose-600 px-1 text-[11px] font-bold text-white"
            >
              {unread}
            </span>
          )}
        </button>
      )}
    </>
  );
}
