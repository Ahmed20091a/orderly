"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Inbox, Send, StickyNote, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/api";
import { PushToggle } from "@/components/admin/push-toggle";
import { cn, formatDateTime } from "@/lib/utils";
import { isSoundMuted, onSoundPreferenceChange, playMessageSound, setSoundMuted, unlockSound } from "@/lib/notify-sound";
import type { HelpTicketStatus, HelpTicketSummary } from "@/lib/types";

const WRITER_LABEL = { merchant: "تاجر", customer: "عميل مسجّل", visitor: "زائر غير مسجّل" } as const;

const STATUS_LABEL: Record<HelpTicketStatus, string> = {
  waiting_support: "مفتوحة",
  answered: "خلصت",
  closed: "مقفولة",
};

const STATUS_TONE: Record<HelpTicketStatus, string> = {
  waiting_support: "bg-amber-50 text-amber-700 ring-amber-200",
  answered: "bg-brand-50 text-brand-700 ring-brand-200",
  closed: "bg-slate-100 text-slate-600 ring-slate-200",
};

const POLL_MS = 10_000;

/** Support-agent aliases: one is picked per conversation and kept for its whole life. */
const AGENT_NAMES = ["مريم", "سارة", "عمرو", "ياسمين", "كريم", "نور", "منى", "طارق"];

function aliasFor(ticketId: string): string {
  let hash = 0;
  for (const ch of ticketId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AGENT_NAMES[hash % AGENT_NAMES.length];
}

export default function AdminHelpPage() {
  const api = useApi();
  const toast = useToast();
  const [tickets, setTickets] = useState<HelpTicketSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [tab, setTab] = useState<"open" | "done">("open");
  const [reply, setReply] = useState("");
  const [note, setNote] = useState("");
  const [ending, setEnding] = useState(false);
  const [endText, setEndText] = useState("تم إنهاء المحادثة");
  const [label, setLabel] = useState("");
  const [kind, setKind] = useState<"admin" | "assistant">("assistant");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [muted, setMutedState] = useState(false);
  const heardRef = useRef<number>(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Sound preference + autoplay-safe unlock; a new message from the person (author "merchant")
  // plays a short tone. The counter starts at the current total so history stays silent.
  useEffect(() => {
    setMutedState(isSoundMuted());
    return onSoundPreferenceChange(() => setMutedState(isSoundMuted()));
  }, []);
  useEffect(() => {
    const unlock = () => unlockSound();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);
  useEffect(() => {
    const incoming = tickets.reduce((n, t) => n + t.messages.filter((m) => m.author === "merchant").length, 0);
    if (heardRef.current === 0) {
      heardRef.current = incoming;
      return;
    }
    if (incoming > heardRef.current) playMessageSound();
    heardRef.current = incoming;
  }, [tickets]);


  const load = useCallback(
    async (silent: boolean) => {
      const result = await api.adminListHelpTickets();
      if (result.ok) {
        setTickets(result.data);
        if (!silent) setLoading(false);
      } else if (!silent) {
        toast.push(result.error, "error");
        setLoading(false);
      }
    },
    [api, toast],
  );

  useEffect(() => {
    load(false);
    const timer = setInterval(() => load(true), POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const selected = tickets.find((t) => t.id === selectedId) ?? null;

  const draftsRef = useRef<Record<string, string>>({});
  const lastSelectedRef = useRef<string | null>(null);

  function openTicket(id: string) {
    // Keep each conversation's half-written reply with its own conversation.
    if (lastSelectedRef.current && lastSelectedRef.current !== id) {
      draftsRef.current[lastSelectedRef.current] = reply;
    }
    setReply(draftsRef.current[id] ?? "");
    lastSelectedRef.current = id;
    setSelectedId(id);
    const t = tickets.find((x) => x.id === id);
    const existing = t?.messages.find((m) => m.author !== "merchant" && m.author !== "note" && m.label)?.label;
    setLabel(existing ?? aliasFor(id));
    if (t && t.unread > 0) {
      // Mark read on open: zero the badge now, confirm through the server action.
      setTickets((all) => all.map((x) => (x.id === id ? { ...x, unread: 0 } : x)));
      api.adminMarkHelpTicketRead(id).then((r) => {
        if (!r.ok) toast.push(r.error, "error");
      });
    }
  }

  const term = search.trim().toLowerCase();
  // A ticket stays open until the admin presses "خلصت المحادثة". A support reply never moves
  // it to done; a new message from the person brings a done ticket back to open.
  const doneTickets = tickets.filter((t) => t.status !== "waiting_support");
  const openCount = tickets.length - doneTickets.length;
  const visibleTickets = tickets.filter((t) => {
    if (tab === "open" ? t.status !== "waiting_support" : t.status === "waiting_support") return false;
    if (unreadOnly && t.unread === 0) return false;
    if (!term) return true;
    return (
      t.name.toLowerCase().includes(term) ||
      t.phone.toLowerCase().includes(term) ||
      t.topic.toLowerCase().includes(term)
    );
  });

  useEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [selected?.messages.length, selectedId]);

  async function sendReply() {
    if (!selected || !reply.trim()) return;
    // The typed name wins every time (owner decision 2026-12-01). A name change drops a
    // "تم تحويلك إلى <name>" line into the conversation server-side.
    const cleanLabel = label.trim();
    if (!cleanLabel) {
      toast.push("اكتب اسمك عشان يظهر مع الرد", "error");
      return;
    }
    setBusy(true);
    const result = await api.adminReplyHelpTicket(selected.id, reply, cleanLabel, kind);
    setBusy(false);
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    setReply("");
    if (lastSelectedRef.current) draftsRef.current[lastSelectedRef.current] = "";
    toast.push("اتبعت الرد", "success");
    await load(true);
  }

  /** One-click welcome: the first staff reply in a conversation, under its support name. */
  async function sendWelcome() {
    if (!selected) return;
    const cleanLabel = label.trim() || aliasFor(selected.id);
    setBusy(true);
    const result = await api.adminReplyHelpTicket(selected.id, `اهلا، معاك ${cleanLabel} من دعم Orderly، اقدر اساعدك ازاي؟`, cleanLabel, kind);
    setBusy(false);
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    toast.push("اتبعت الترحيب", "success");
    await load(true);
  }

  async function sendNote() {
    if (!selected || !note.trim()) return;
    setBusy(true);
    const result = await api.adminNoteHelpTicket(selected.id, note);
    setBusy(false);
    if (!result.ok) {
      toast.push(result.error, "error");
      return;
    }
    setNote("");
    toast.push("اتحفظت الملاحظة", "success");
    await load(true);
  }

  const unreadTotal = tickets.reduce((sum, t) => sum + t.unread, 0);

  // Unread count in the tab title so the admin notices from another tab.
  useEffect(() => {
    document.title = unreadTotal > 0 ? `(${unreadTotal}) تذاكر الدعم` : "تذاكر الدعم";
    return () => {
      document.title = "تذاكر الدعم";
    };
  }, [unreadTotal]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-black text-ink">تذاكر الدعم</h1>
          <p className="mt-0.5 text-[13px] text-ink-mute">
            {unreadTotal > 0 ? `${unreadTotal} رسالة جديدة مستنية رد` : "مفيش رسائل جديدة"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 [&>*]:shrink-0">
          {doneTickets.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              loading={busy}
              onClick={async () => {
                if (!window.confirm(`حذف ${doneTickets.length} تذكرة مترد عليها/مقفولة نهائيًا؟`)) return;
                setBusy(true);
                for (const t of doneTickets) {
                  const result = await api.adminDeleteHelpTicket(t.id);
                  if (!result.ok) toast.push(result.error, "error");
                }
                setBusy(false);
                toast.push("اتمسحت التذاكر المنتهية", "success");
                if (selectedId && doneTickets.some((t) => t.id === selectedId)) setSelectedId(null);
                await load(true);
              }}
            >
              مسح المنتهية ({doneTickets.length})
            </Button>
          )}
          <PushToggle />
          <Button
            variant="outline"
            size="sm"
            onClick={() => setSoundMuted(!muted)}
            aria-label={muted ? "تشغيل صوت التنبيه" : "كتم صوت التنبيه"}
            aria-pressed={muted}
            title={muted ? "تشغيل صوت التنبيه" : "كتم صوت التنبيه"}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </Button>
          <Button variant="outline" size="sm" onClick={() => load(false)} loading={busy && loading}>
            تحديث
          </Button>
        </div>
      </div>

      {loading ? (
        <p className="py-12 text-center text-sm text-ink-mute">بنحمّل التذاكر...</p>
      ) : tickets.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 py-14 text-ink-mute">
          <Inbox className="h-8 w-8" />
          <p className="text-sm font-semibold">مفيش تذاكر دعم لسه</p>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          {/* Ticket list */}
          <div className={cn("space-y-2", selected && "hidden lg:block")}>
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1" role="tablist" aria-label="حالة التذاكر">
              {([["open", `مفتوحة (${openCount})`], ["done", `خلصت (${doneTickets.length})`]] as const).map(([key, text]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={cn(
                    "h-9 flex-1 rounded-lg text-[12.5px] font-bold transition",
                    tab === key ? "bg-white text-ink shadow-sm" : "text-ink-mute hover:text-ink",
                  )}
                >
                  {text}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="دوّر بالاسم أو الرقم..."
                  aria-label="بحث في التذاكر"
                />
              </div>
              <button
                type="button"
                onClick={() => setUnreadOnly((v) => !v)}
                aria-pressed={unreadOnly}
                className={cn(
                  "h-11 shrink-0 whitespace-nowrap rounded-xl border px-3 text-[12.5px] font-bold transition",
                  unreadOnly ? "border-brand-400 bg-brand-50 text-brand-700" : "border-slate-300 bg-white text-ink-mute hover:text-ink",
                )}
              >
                غير المقروءة
              </button>
            </div>
            {visibleTickets.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-[13px] text-ink-mute">
                {unreadOnly || term ? "مفيش نتايج مطابقة" : tab === "open" ? "مفيش تذاكر مفتوحة" : "مفيش محادثات خلصت"}
              </p>
            ) : (
              visibleTickets.map((t) => {
                const last = t.messages[t.messages.length - 1];
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openTicket(t.id)}
                    className={cn(
                      "w-full rounded-xl border px-3.5 py-3 text-start transition",
                      selectedId === t.id ? "border-brand-400 bg-brand-50" : "border-slate-200 bg-white hover:border-slate-300",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className={cn("truncate text-[13.5px] text-ink", t.unread > 0 ? "font-black" : "font-bold")}>{t.name}</p>
                      <span className="shrink-0 text-[10.5px] text-ink-mute">{t.lastMessageAt ? formatDateTime(t.lastMessageAt) : ""}</span>
                    </div>
                    <p className="mt-0.5 truncate text-[12.5px] text-ink-mute">
                      {t.topic}
                      {last ? ` · ${last.body}` : ""}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-[11.5px] text-ink-mute">
                      <span className="flex items-center gap-1.5">
                        <Badge tone={STATUS_TONE[t.status]}>{STATUS_LABEL[t.status]}</Badge>
                        <Badge>{WRITER_LABEL[t.writer]}</Badge>
                      </span>
                      {t.unread > 0 && <span className="rounded-full bg-brand-600 px-2 py-0.5 font-bold text-white">{t.unread} جديدة</span>}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Thread */}
          {selected ? (
            <div className="flex flex-col rounded-2xl border border-slate-200 bg-white">
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label="رجوع للقائمة"
                  className="rounded-lg p-1 text-ink-mute transition hover:bg-slate-100 hover:text-ink lg:hidden"
                >
                  <ArrowRight className="h-5 w-5" />
                </button>
                <div className="flex-1">
                  <p className="text-sm font-bold text-ink">{selected.name}</p>
                  <p className="text-[12px] text-ink-mute">
                    {WRITER_LABEL[selected.writer]} · {selected.topic} · <span dir="ltr">{selected.phone}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={STATUS_TONE[selected.status]}>{STATUS_LABEL[selected.status]}</Badge>
                  {selected.status !== "closed" && !ending && (
                    <Button
                      variant={selected.status === "waiting_support" ? "primary" : "outline"}
                      size="sm"
                      loading={busy}
                      onClick={async () => {
                        const finishing = selected.status === "waiting_support";
                        if (finishing) {
                          setEndText("تم إنهاء المحادثة");
                          setEnding(true);
                          return;
                        }
                        setBusy(true);
                        const r = await api.adminSetHelpTicketStatus(selected.id, "waiting_support");
                        setBusy(false);
                        if (!r.ok) {
                          toast.push(r.error, "error");
                          return;
                        }
                        toast.push("المحادثة رجعت مفتوحة", "success");
                        await load(true);
                      }}
                    >
                      {selected.status === "waiting_support" ? "خلصت المحادثة" : "رجّعها مفتوحة"}
                    </Button>
                  )}
                  {ending && selected.status !== "closed" && (
                    <div className="flex items-center gap-2">
                      <Input
                        value={endText}
                        onChange={(e) => setEndText(e.target.value)}
                        maxLength={200}
                        aria-label="سطر الإنهاء"
                        className="h-9 w-48"
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        loading={busy}
                        disabled={!endText.trim()}
                        onClick={async () => {
                          setBusy(true);
                          const r = await api.adminEndHelpTicket(selected.id, endText);
                          setBusy(false);
                          if (!r.ok) {
                            toast.push(r.error, "error");
                            return;
                          }
                          toast.push("المحادثة اتنهت", "success");
                          setEnding(false);
                          setSelectedId(null);
                          await load(true);
                        }}
                      >
                        إنهاء
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setEnding(false)}>
                        إلغاء
                      </Button>
                    </div>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    loading={busy}
                    onClick={async () => {
                      if (selected.status === "closed") {
                        setBusy(true);
                        const r = await api.adminSetHelpTicketStatus(selected.id, "answered");
                        setBusy(false);
                        if (!r.ok) {
                          toast.push(r.error, "error");
                          return;
                        }
                        toast.push("المحادثة اتجددت", "success");
                        await load(true);
                        return;
                      }
                      if (!window.confirm("قفل المحادثة هيحذفها نهائيًا فورًا، زي ما العميل بيقفلها. متأكد؟")) return;
                      setBusy(true);
                      const r = await api.adminDeleteHelpTicket(selected.id);
                      setBusy(false);
                      if (!r.ok) {
                        toast.push(r.error, "error");
                        return;
                      }
                      toast.push("المحادثة اتقفلت واتمسحت نهائيًا", "success");
                      setSelectedId(null);
                      await load(true);
                    }}
                  >
                    {selected.status === "closed" ? "تجديد المحادثة" : "قفل المحادثة"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    loading={busy}
                    onClick={async () => {
                      if (!window.confirm("حذف التذكرة دي نهائيًا؟ مش هتقدر ترجعها.")) return;
                      setBusy(true);
                      const result = await api.adminDeleteHelpTicket(selected.id);
                      setBusy(false);
                      if (!result.ok) {
                        toast.push(result.error, "error");
                        return;
                      }
                      toast.push("التذكرة اتمسحت", "success");
                      setSelectedId(null);
                      await load(true);
                    }}
                  >
                    حذف
                  </Button>
                </div>
              </div>

              <div ref={scrollRef} className="max-h-[46vh] flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {selected.messages.map((m, i) =>
                  m.author === "system" ? (
                    <p key={i} className="py-0.5 text-center text-[11.5px] font-semibold text-ink-mute">{m.body}</p>
                  ) : m.author === "note" ? (
                    <div key={i} className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5">
                      <p className="mb-0.5 flex items-center gap-1.5 text-[11px] font-bold text-amber-700">
                        <StickyNote className="h-3.5 w-3.5" />
                        ملاحظة داخلية · <time dateTime={new Date(m.at).toISOString()}>{formatDateTime(m.at)}</time>
                      </p>
                      <p className="whitespace-pre-wrap text-[13px] leading-6 text-amber-900">{m.body}</p>
                    </div>
                  ) : (
                    <div key={i} className={cn("flex", m.author === "merchant" ? "justify-start" : "justify-end")}>
                      <div
                        className={cn(
                          "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-6",
                          m.author === "merchant" ? "rounded-br-md bg-slate-100 text-ink" : "rounded-bl-md bg-brand-600 text-white",
                        )}
                      >
                        <p className={cn("mb-0.5 text-[11px] font-bold", m.author === "merchant" ? "text-ink-mute" : "text-white/80")}>
                          {m.author === "merchant" ? selected.name : (m.label ?? "الدعم")} · <time dateTime={new Date(m.at).toISOString()}>{formatDateTime(m.at)}</time>
                        </p>
                        <p className="whitespace-pre-wrap">{m.body}</p>
                      </div>
                    </div>
                  ),
                )}
              </div>

              <div className="space-y-3 border-t border-slate-100 p-4">
                {/* Owner decision 2026-12-01: the welcome button is a permanent fixture
                    above the reply-as selector, not only on unanswered conversations. */}
                <Button variant="subtle" size="sm" onClick={sendWelcome} loading={busy}>
                  ابعت رسالة الترحيب
                </Button>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="w-32 shrink-0">
                    <label htmlFor="help-kind" className="mb-1 block text-[11.5px] font-bold text-ink-mute">بترسل كـ</label>
                    <select
                      id="help-kind"
                      value={kind}
                      onChange={(e) => setKind(e.target.value === "admin" ? "admin" : "assistant")}
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm text-ink focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                    >
                      <option value="assistant">المساعد</option>
                      <option value="admin">أحمد</option>
                    </select>
                  </div>
                  <div className="w-32 shrink-0">
                    <label htmlFor="help-label" className="mb-1 block text-[11.5px] font-bold text-ink-mute">الرد باسم</label>
                    <Input id="help-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="اسم الدعم" />
                  </div>
                  <div className="flex min-w-full flex-1 items-end gap-2 sm:min-w-0">
                    <Textarea
                      value={reply}
                      onChange={(e) => setReply(e.target.value)}
                      rows={1}
                      aria-label="الرد على التاجر"
                      placeholder="اكتب ردك للتاجر..."
                      className="min-h-[44px] flex-1"
                    />
                    <Button onClick={sendReply} loading={busy} disabled={!reply.trim()} size="md" aria-label="إرسال الرد">
                      <Send className="h-4 w-4 -scale-x-100" />
                      رد
                    </Button>
                  </div>
                </div>
                <details className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <summary className="cursor-pointer text-[12.5px] font-bold text-ink-soft">ملاحظة داخلية (التاجر مش بيشوفها)</summary>
                  <div className="mt-2 flex items-end gap-2">
                    <Textarea
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      rows={1}
                      aria-label="ملاحظة داخلية"
                      placeholder="ملاحظة ليك أو للإدارة..."
                      className="min-h-[44px] flex-1 bg-white"
                    />
                    <Button variant="outline" size="md" onClick={sendNote} loading={busy} disabled={!note.trim()}>
                      حفظ
                    </Button>
                  </div>
                </details>
              </div>
            </div>
          ) : (
            <div className="hidden items-center justify-center rounded-2xl border border-dashed border-slate-300 text-ink-mute lg:flex">
              <p className="py-16 text-sm font-semibold">اختار تذكرة من القايمة</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
