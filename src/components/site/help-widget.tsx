"use client";

import { cleanBrand } from "@/lib/brand-text";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowRight, Bot, Check, MessageCircle, Plus, Send, X } from "lucide-react";
import { useApi } from "@/lib/api";
import { IS_DEMO } from "@/lib/config";
import { supportWhatsappLink } from "@/lib/support-link";
import { cleanHelpName, cleanHelpPhone, isDoneSignal, type HelpTopic } from "@/lib/help";
import { cn } from "@/lib/utils";
import { playMessageSound, unlockSound } from "@/lib/notify-sound";

type ChatMsg = {
  id: string;
  kind: "bot" | "user" | "support" | "sys";
  label?: string | null;
  body: string;
  at: number;
  /** Option-node ids rendered as tappable choices under this message. */
  chips?: string[];
  pending?: boolean;
};

type Stored = { id: string; claim: string; name?: string; phone?: string };

type ServerMessage = { id: string; author: "merchant" | "admin" | "assistant" | "system"; label: string | null; body: string; at: string };
type ServerThread = {
  id: string;
  status: "waiting_support" | "answered" | "closed";
  messages: ServerMessage[];
};

/** Bot decision tree: every step stays in the thread as chat messages. */
type TreeNode = { id: string; label: string; answer?: string; children?: TreeNode[]; contact?: boolean };

const CONTACT_ID = "contact-support";
const CONTACT_NODE: TreeNode = { id: CONTACT_ID, label: "كلّم فريق الدعم", contact: true };

const TREE: TreeNode[] = [
  {
    id: "orders",
    label: "الطلبات",
    children: [
      { id: "orders-new", label: "طلب جديد مش بيظهر", answer: "أي طلب جديد بيوصل للوحة الطلبات فورًا. لو وصلك إشعار ومش ظاهر، حدّث صفحة الطلبات وهيطلع." },
      { id: "orders-status", label: "عايز أغيّر حالة طلب", answer: "من صفحة الطلب تقدر تغيّر حالته (جديد، مؤكد، قيد التحضير، اتشحن، اتسلّم)، والعميل بيشوف التحديث لحظيًا من رابط التتبع." },
      { id: "orders-track", label: "رابط التتبع بتاع العميل", answer: "كل طلب ليه رابط تتبع بمعرّف عشوائي طويل. تلاقيه في صفحة الطلب، ابعته للعميل ويفتح من غير تسجيل ولا كلمة سر." },
    ],
  },
  {
    id: "store",
    label: "المتجر والمنتجات",
    children: [
      { id: "store-activate", label: "تفعيل صفحة المتجر", answer: "من صفحة المتجر فعّل صفحتك المجانية، اختار اسم الرابط، وانسخه وابعته لعملائك." },
      { id: "store-products", label: "إضافة منتجات", answer: "من صفحة المتجر تقدر تضيف منتجاتك بالاسم والسعر والصورة، وهتظهر على صفحة متجرك على طول." },
      { id: "store-slug", label: "تغيير رابط المتجر", answer: "اسم الرابط بيتغيّر من صفحة المتجر. الرابط القديم بيبطّل، فابعت الرابط الجديد لعملائك بعد التغيير." },
    ],
  },
  {
    id: "pay",
    label: "الدفع",
    children: [
      { id: "pay-methods", label: "طرق الدفع المتاحة", answer: "الدفع حاليًا يدوي: إنستاباي، فودافون كاش، أو كاش عند الاستلام، وبتسجّل حالة الدفع من صفحة الطلب." },
      { id: "pay-status", label: "تسجيل حالة الدفع", answer: "من صفحة الطلب سجّل حالة الدفع (لم يدفع، مدفوع جزئي، مدفوع بالكامل) عشان حساباتك تفضل مظبوطة." },
    ],
  },
  {
    id: "account",
    label: "مشكلة في الحساب",
    children: [
      { id: "account-password", label: "نسيت كلمة السر", answer: "من صفحة الدخول اضغط «نسيت كلمة السر» وهيوصلك رابط على بريدك تعيّن بيه كلمة سر جديدة." },
      {
        id: "account-login",
        label: "مش قادر أدخل حسابي",
        answer: "لو «نسيت كلمة السر» مش رادية أو المشكلة مستمرة، فريق الدعم هيساعدك يوصل لحسابك.",
        children: [CONTACT_NODE],
      },
    ],
  },
  {
    id: "other",
    label: "مشكلتي مش موجودة هنا",
    answer: "ماشي، دوس على «كلّم فريق الدعم» تحت، وهيردو عليك هنا في المحادثة.",
    children: [CONTACT_NODE],
  },
];

const NODE_INDEX: Record<string, TreeNode> = {};
(function index(nodes: TreeNode[]) {
  for (const n of nodes) {
    NODE_INDEX[n.id] = n;
    if (n.children) index(n.children);
  }
})([...TREE, CONTACT_NODE]);

const FAQ_LEAVES: TreeNode[] = Object.values(NODE_INDEX).filter((n) => n.answer);

// The bot answers free text itself before support is ever involved (owner decision
// 2026-12-01: no instant staff handoff - FAQ first, humans only on explicit request).
// Arabic matching folds hamza/alef forms, ta marbuta and yeh variants, drops diacritics
// and the definite article, so "الطلبات" and "طلب" compare equal.
const normAr = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[\u0623\u0625\u0622\u0671]/g, "\u0627")
    .replace(/\u0629/g, "\u0647")
    .replace(/\u0649/g, "\u064A");
const faqWords = (s: string): string[] =>
  normAr(s)
    .split(/[^\p{L}\p{N}]+/u)
    .map((w) => w.replace(/^\u0627\u0644/, ""))
    .filter((w) => w.length >= 3);

function matchFaq(text: string): TreeNode | null {
  const q = new Set(faqWords(text));
  if (q.size === 0) return null;
  let best: TreeNode | null = null;
  let bestScore = 0;
  for (const n of FAQ_LEAVES) {
    const label = new Set(faqWords(n.label));
    const answer = new Set(faqWords(n.answer ?? ""));
    let score = 0;
    for (const w of q) {
      if (label.has(w)) score += 2;
      else if (answer.has(w)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return bestScore >= 2 ? best : null;
}

// Typed phrases that count as the visitor explicitly asking for a human; they open the
// same intake as tapping "كلّم فريق الدعم". Anything else stays with the bot.
const HUMAN_RE = /(اكلم|اتكلم|اتواصل|تواصل).*(حد|فريق|دعم|موظف|بشر|انسان)|(خدمه العملاء)|(حد من الدعم)|(دعم فني)/;
const wantsHuman = (text: string): boolean => HUMAN_RE.test(normAr(text));

// Visitor chat state lives in localStorage: the conversation survives reloads, new tabs and
// browser restarts, so the visitor can always come back to it (owner decision 2026-12-01: keep
// the open conversation and never start a new one until the visitor ends the current one).
const store = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
// Conversation text (bot lines, the visitor's own lines) is kept in sessionStorage only: it
// is gone when the tab closes. The real conversation lives on the server and is reloaded
// with the ticket id + claim, which are the only identity kept on the device (plus the name).
const chatStore = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};
// The device identity (ticket id + claim secret, name) expires after 30 days without use.
const IDENTITY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const TOUCHED_KEY = "orderly.help.touched.v1";
function touchIdentity() {
  try {
    store()?.setItem(TOUCHED_KEY, String(Date.now()));
  } catch {
    /* private mode */
  }
}
/** Clears an expired device identity and any legacy chat text an older build left in localStorage. */
function expireIdentity() {
  try {
    const st = store();
    if (!st) return;
    const doomed: string[] = [];
    for (let i = 0; i < st.length; i++) {
      const k = st.key(i);
      if (k && k.startsWith("orderly.help.chat.")) doomed.push(k);
    }
    doomed.forEach((k) => st.removeItem(k));
    const touched = Number(st.getItem(TOUCHED_KEY) ?? 0);
    if (touched && Date.now() - touched > IDENTITY_TTL_MS) {
      [LIST_KEY, ACTIVE_KEY, "orderly.help.id.v1", SUPPORT_NAME_KEY, TOUCHED_KEY].forEach((k) => st.removeItem(k));
    }
  } catch {
    /* non-critical */
  }
}
const OWNER_KEY = "orderly.help.owner.v1";
const LIST_KEY = "orderly.help.list.v1";
const ACTIVE_KEY = "orderly.help.v1";
const CHAT_NEW_KEY = "orderly.help.chat.new";
const chatKey = (ticketId: string | null) => (ticketId ? `orderly.help.chat.${ticketId}` : CHAT_NEW_KEY);
const POLL_MS = 15_000;
const POLL_IDLE_MS = 60_000;
const IDLE_CLOSE_MS = 60_000;
const OPEN_KEY = "orderly.help.open";
const INTAKE_KEY = "orderly.help.intake";
const TYPING_MS = 1000;
// Intake steps reply a little slower so the two-step form feels like a person reading it.
const INTAKE_TYPING_MS = 2000;
const NEW_CHAT_LOCKED_NOTE = "لازم تنهي المحادثة الحالية الأول عشان تبدأ محادثة جديدة.";
const DEFAULT_TOPIC: HelpTopic = "حاجة تانية";

const GREETING = "أهلاً بيك في دعم Orderly 👋 اختار موضوع من دول ورد عليك فورًا، أو اكتب سؤالك وأنا هجاوبك على طول.";

// the widget's avatar is the Orderly logo (owner decision, 2026-12-02)
const OrderlyAvatar = ({ className }: { className?: string }) => (
  // eslint-disable-next-line @next/next/no-img-element
  <img src="/icon-192.png" alt="" aria-hidden className={cn("shrink-0 rounded-full bg-white object-cover", className)} />
);
const ASK_NAME = "أهلاً بيك في دعم Orderly 👋 عشان نقدر نساعدك صح، الأول اسمك إيه؟";
const DONE_LINE = "تم الانتهاء";

let seq = 0;
const nextId = () => `m${Date.now()}-${seq++}`;
const botMsg = (body: string, chips?: string[]): ChatMsg => ({ id: nextId(), kind: "bot", body, at: Date.now(), chips });
const userMsg = (body: string, pending = false): ChatMsg => ({ id: nextId(), kind: "user", body, at: Date.now(), pending });
// Small centered system line (WhatsApp-style), not a bubble: handoff and status notes.
const sysMsg = (body: string): ChatMsg => ({ id: nextId(), kind: "sys", body, at: Date.now() });
// The support teammate a conversation is assigned to: a male Egyptian first name drawn
// deterministically from the ticket id, so the visitor, the staff inbox and any device
// all see the same name for the same conversation, and different conversations get
// different names. Stable for the life of the ticket.
const SUPPORT_NAMES = ["كريم", "محمود", "مصطفى", "عمر", "طارق", "حسام", "أدهم", "يوسف", "مروان", "شريف", "هشام", "عمرو"] as const;
function supportNameFor(ticketId: string): string {
  const byte = parseInt(ticketId.replace(/-/g, "").slice(0, 2), 16);
  return SUPPORT_NAMES[Number.isNaN(byte) ? 0 : byte % SUPPORT_NAMES.length];
}
// The welcome stage's second beat: the problem options, sent a moment after the welcome bubble.
const optionsMsg = (): ChatMsg => botMsg("اختار موضوع من دول:", TREE.map((n) => n.id));

function readList(): Stored[] {
  expireIdentity();
  try {
    const st = store();
    let raw = st?.getItem(LIST_KEY) ?? null;
    if (!raw) {
      // one-time move of a thread an older build saved in localStorage
      raw = localStorage.getItem(LIST_KEY);
      if (raw) st?.setItem(LIST_KEY, raw);
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Stored[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t) => t && typeof t.id === "string" && typeof t.claim === "string");
  } catch {
    return [];
  }
}

// The visitor's name/phone, asked once at the very start of the first conversation
// and reused afterwards so they never have to type it again on the same device.
type VisitorId = { name: string; phone: string };

function readVisitorId(): VisitorId | null {
  try {
    const raw = localStorage.getItem("orderly.help.id.v1");
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VisitorId;
    if (!parsed || typeof parsed.name !== "string" || !parsed.name.trim()) return null;
    // the phone number is never kept on the device: it is asked again for a new conversation
    return { name: parsed.name, phone: "" };
  } catch {
    return null;
  }
}

function writeVisitorId(id: VisitorId) {
  try {
    localStorage.setItem("orderly.help.id.v1", JSON.stringify({ name: id.name }));
    touchIdentity();
  } catch {
    /* private mode */
  }
}

// The assigned support name, remembered per ticket so a reopened chat keeps it in the
// header and the conversations list even before any staff reply arrives on this device.
const SUPPORT_NAME_KEY = "orderly.help.supportname.v1";
function readSupportName(ticketId: string | null | undefined): string | null {
  if (!ticketId) return null;
  try {
    const raw = localStorage.getItem(SUPPORT_NAME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, string>;
    const name = parsed?.[ticketId];
    return typeof name === "string" && name.trim() ? name : null;
  } catch {
    return null;
  }
}
function writeSupportName(ticketId: string, name: string) {
  try {
    const raw = localStorage.getItem(SUPPORT_NAME_KEY);
    const map: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[ticketId] = name;
    const keys = Object.keys(map);
    if (keys.length > 20) delete map[keys[0]];
    localStorage.setItem(SUPPORT_NAME_KEY, JSON.stringify(map));
  } catch {
    /* private mode: name just is not persisted */
  }
}

function writeList(list: Stored[]) {
  try {
    store()?.setItem(LIST_KEY, JSON.stringify(list.slice(-20).map(({ id, claim, name }) => ({ id, claim, name }))));
    touchIdentity();
  } catch {
    /* private mode: list just is not persisted */
  }
}

function readActive(): Stored | null {
  expireIdentity();
  // The active pointer is the old single-ticket key so existing visitors keep their thread.
  try {
    let raw = store()?.getItem(ACTIVE_KEY) ?? null;
    if (!raw) {
      raw = localStorage.getItem(ACTIVE_KEY);
      if (raw) store()?.setItem(ACTIVE_KEY, raw);
    }
    if (raw) {
      const parsed = JSON.parse(raw) as Stored;
      if (typeof parsed.id === "string" && typeof parsed.claim === "string") return parsed;
    }
  } catch {
    /* corrupted entry: treated as absent */
  }
  return null;
}

function writeActive(t: Stored | null) {
  try {
    if (t) {
      store()?.setItem(ACTIVE_KEY, JSON.stringify({ id: t.id, claim: t.claim, name: t.name }));
      touchIdentity();
    }
    else store()?.removeItem(ACTIVE_KEY);
  } catch {
    /* non-critical */
  }
}

function readLocalChat(ticketId: string | null): ChatMsg[] {
  try {
    const raw = chatStore()?.getItem(chatKey(ticketId)) ?? null;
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
  const [view, setView] = useState<"chat" | "list">("chat");
  const [ticket, setTicket] = useState<Stored | null>(null);
  const [ticketList, setTicketList] = useState<Stored[]>([]);
  const [listThreads, setListThreads] = useState<Record<string, ServerThread>>({});
  const [local, setLocal] = useState<ChatMsg[]>([]);
  const [server, setServer] = useState<ServerThread | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [awaiting, setAwaiting] = useState<"name" | "phone" | null>(null);
  const [intakeDraft, setIntakeDraft] = useState("");
  const [intake, setIntake] = useState(false);
  const [pendingName, setPendingName] = useState("");
  const [pendingPhone, setPendingPhone] = useState("");
  // Support name shown in the header from the moment of handoff, before the first staff reply.
  const [handoffName, setHandoffName] = useState<string | null>(null);
  // Admin-set support name and welcome line (empty = rotating names and the built-in greeting).
  const brandRef = useRef<{ name: string; welcome: string }>({ name: "", welcome: "" });
  useEffect(() => {
    fetch("/api/help/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((c: { name?: unknown; welcome?: unknown } | null) => {
        if (c) brandRef.current = { name: cleanBrand(c.name, 30, true), welcome: cleanBrand(c.welcome, 300, false) };
      })
      .catch(() => {});
  }, []);
  const [waLink, setWaLink] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  // the visitor's name is not kept on the device once a chat has ended (any path): the next chat asks again
  useEffect(() => {
    if (!closed) return;
    try {
      localStorage.removeItem("orderly.help.id.v1");
    } catch {
      /* private mode */
    }
  }, [closed]);
  const [unread, setUnread] = useState(0);
  const lastHeardRef = useRef<string>("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  function growComposer() {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const optionsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [intakeShown, setIntakeShown] = useState(false);
  const [askTick, setAskTick] = useState(0);
  const activityRef = useRef(0);
  const intakeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Account switch (item 13): conversations saved in this browser belong to the account
  // (or anonymous visitor) that started them. When the signed-in user changes, wipe the
  // previous owner's chats so nobody sees another account's conversations.
  // Owner ask (2 Dec 2026): any identity change (login, logout, signup, session switch or expiry)
  // restarts the chat as first time. The check runs on mount, on every route change (login and logout
  // navigate) and when the tab regains focus (expiry or a switch made in another tab).
  const [authTick, setAuthTick] = useState(0);
  useEffect(() => {
    const bump = () => {
      if (document.visibilityState === "visible") setAuthTick((n) => n + 1);
    };
    document.addEventListener("visibilitychange", bump);
    window.addEventListener("focus", bump);
    return () => {
      document.removeEventListener("visibilitychange", bump);
      window.removeEventListener("focus", bump);
    };
  }, []);
  useEffect(() => {
    let alive = true;
    api.getSession().then((session) => {
      if (!alive) return;
      const st = store();
      if (!st) return;
      const owner = session?.userId ?? "anon";
      const prev = st.getItem(OWNER_KEY);
      if (prev === owner) return;
      st.setItem(OWNER_KEY, owner);
      st.removeItem(LIST_KEY);
      st.removeItem(ACTIVE_KEY);
      chatStore()?.removeItem(CHAT_NEW_KEY);
      const doomed: string[] = [];
      for (let i = 0; i < st.length; i++) {
        const k = st.key(i);
        if (k && k.startsWith("orderly.help.chat.")) doomed.push(k);
      }
      doomed.forEach((k) => st.removeItem(k));
      st.removeItem(INTAKE_KEY);
      st.removeItem("orderly.help.id.v1");
      st.removeItem(SUPPORT_NAME_KEY);
      chatStore()?.removeItem(INTAKE_KEY);
      setTicketList([]);
      setTicket(null);
      setLocal([]);
      setServer(null);
      setOpen(false);
      setAwaiting(null);
      setIntake(false);
      setClosed(false);
    });
    return () => {
      alive = false;
    };
  }, [api, pathname, authTick]);

  // Owner spec (2 Dec 2026): a page change or a click outside the panel only hides the panel (the
  // launcher shows again). The conversation stays saved; opening the launcher shows the same chat.
  // Only End then X deletes it (startNew). The pre-v10.1.25 open flag is cleared, never restored.
  const panelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    try {
      window.sessionStorage.removeItem(OPEN_KEY);
    } catch {
      /* storage blocked */
    }
  }, []);
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  // Intake persistence starts only after the panel was opened once, so the first mount cannot wipe it.
  const openRestored = useRef(false);
  useEffect(() => {
    if (open) openRestored.current = true;
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      const el = panelRef.current;
      if (el && e.target instanceof Node && !el.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  useEffect(() => {
    // Migrate the single-ticket storage into the conversations list.
    const list = readList();
    const active = readActive();
    if (active && !list.some((t) => t.id === active.id)) {
      list.push(active);
      writeList(list);
    }
    setTicketList(list);
    setTicket(active);
  }, []);

  // Activity tracking feeds the poll slowdown (active tab polls faster) and the idle
  // auto-close below.
  useEffect(() => {
    activityRef.current = Date.now();
    const onActivity = () => {
      activityRef.current = Date.now();
    };
    const events = ["click", "keydown", "scroll", "pointerdown", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
    };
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

  // The intake step (name box, phone box) is part of the saved conversation: a full page load
  // (signup, login) must put the visitor back on the same step, not at the first question.
  useEffect(() => {
    if (!openRestored.current || ticket) return;
    try {
      const store = chatStore();
      if (!store) return;
      if (awaiting) store.setItem(INTAKE_KEY, JSON.stringify({ awaiting, intake, name: pendingName, phone: pendingPhone }));
      else store.removeItem(INTAKE_KEY);
    } catch {
      /* non-critical */
    }
  }, [awaiting, intake, pendingName, pendingPhone, ticket]);

  // Persist the local (bot + setup) segment of the active conversation so it survives reloads.
  useEffect(() => {
    // Never persist an empty thread: on mount this effect fires before the saved chat is
    // restored, and writing [] would clobber it.
    if (local.length === 0) return;
    try {
      chatStore()?.setItem(chatKey(ticket?.id ?? null), JSON.stringify(local.filter((m) => !m.pending).slice(-60)));
    } catch {
      /* private mode: chat just is not persisted */
    }
  }, [local, ticket?.id]);

  // Every new conversation starts at the very first step: the name box with its confirm
  // button, then the phone box, then the welcome and options. A stored identity only
  // prefills the boxes; it never skips them.
  const startFresh = useCallback((): ChatMsg[] => {
    const id = readVisitorId();
    setPendingName(id?.name ?? "");
    setPendingPhone(id?.phone ?? "");
    setIntakeDraft(id?.name ?? "");
    setIntake(true);
    setAwaiting("name");
    // The first question also arrives with typing dots first; the box shows after it.
    setAskTick((n) => n + 1);
    return [];
  }, []);

  const botReplyRef = useRef<typeof botReply | null>(null);
  useEffect(() => {
    botReplyRef.current = botReply;
  });
  useEffect(() => {
    if (askTick > 0) botReplyRef.current?.(ASK_NAME, undefined, INTAKE_TYPING_MS);
  }, [askTick]);

  // Widget sound is always on (no mute toggle here; the admin page keeps its own).
  // The context unlocks on the first real gesture (autoplay policy).
  useEffect(() => {
    const unlock = () => unlockSound();
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);
  useEffect(() => {
    const incoming = (server?.messages ?? []).filter((m) => m.author !== "merchant");
    const latest = incoming[incoming.length - 1];
    // Dedupe by the immutable server message id; a (time, length) pair can collide.
    const latestKey = latest ? String(latest.id) : "";
    if (!lastHeardRef.current) {
      lastHeardRef.current = latestKey;
      return;
    }
    if (latestKey && latestKey !== lastHeardRef.current) {
      lastHeardRef.current = latestKey;
      playMessageSound(true);
    }
  }, [server]);

  const loadThread = useCallback(async (t: Stored, silent: boolean) => {
    try {
      const res = await fetch(`/api/help/${t.id}`, { cache: "no-store", headers: { "x-help-claim": t.claim } });
      const data = (await res.json()) as { ok?: boolean; ticket?: ServerThread };
      if (res.status === 404) {
        // Gone server-side: drop it everywhere.
        setTicketList((list) => {
          const next = list.filter((x) => x.id !== t.id);
          writeList(next);
          return next;
        });
        try {
          chatStore()?.removeItem(chatKey(t.id));
        } catch {
          /* non-critical */
        }
        if (ticket?.id === t.id) {
          writeActive(null);
          setTicket(null);
          setServer(null);
          setClosed(false);
          setLocal(startFresh());
        }
        return;
      }
      if (!res.ok || !data.ticket) {
        if (!silent) {
          setLocal((l) => [...l, botMsg("تعذر تحميل المحادثة، جرب تاني.")]);
          playMessageSound(true);
        }
        return;
      }
      setServer(data.ticket);
      setClosed(data.ticket.status === "closed");
      const staff = data.ticket.messages.find((m) => m.author !== "merchant" && m.label)?.label;
      if (staff) writeSupportName(t.id, staff);
      // Server copies replace optimistic local bubbles.
      setLocal((l) => l.filter((m) => !m.pending));
    } catch {
      if (!silent) {
        setLocal((l) => [...l, botMsg("حصلت مشكلة في الاتصال، جرب تاني.")]);
        playMessageSound(true);
      }
    }
  }, [ticket?.id, startFresh]);

  // Poll while the panel is open and a ticket exists. A hidden tab does not poll at all, and an
  // idle conversation slows down: 15 seconds while the person is active, a minute after two quiet
  // minutes. Coming back to the tab refreshes immediately.
  useEffect(() => {
    if (!open || !ticket || view !== "chat") return;
    loadThread(ticket, true);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (stopped) return;
      const idle = Date.now() - activityRef.current > 2 * 60_000;
      const wait = idle ? POLL_IDLE_MS : POLL_MS;
      timer = setTimeout(() => {
        if (!stopped && !document.hidden) void loadThread(ticket, true);
        schedule();
      }, wait);
    };
    schedule();
    const onVisible = () => {
      if (document.hidden) return;
      activityRef.current = Date.now();
      void loadThread(ticket, true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [open, ticket, view, loadThread]);

  // When support first joins, the thread says who the visitor is talking to (stable per conversation).
  const staffLabel = (server?.messages ?? []).find((m) => m.author !== "merchant" && m.label)?.label ?? null;

  // A quiet conversation ends itself: after a minute without any visitor activity the
  // conversation closes with the closing line, but only once support has actually replied
  // and the visitor is not waiting on an answer (owner ask 2026-12-01).
  const draftRef = useRef("");
  draftRef.current = draft;
  const endChatRef = useRef<() => void>(() => {});
  endChatRef.current = () => {
    void idleClose();
  };
  useEffect(() => {
    if (!ticket || closed) return;
    const iv = setInterval(() => {
      if (Date.now() - activityRef.current < IDLE_CLOSE_MS) return;
      // a half-typed message means the visitor is still there: never close under a draft
      if (draftRef.current.trim()) return;
      const msgs = server?.messages ?? [];
      const newest = msgs[msgs.length - 1];
      const staffReplied = msgs.some((m) => m.author === "admin" || m.author === "assistant");
      const waitingOnStaff = local.some((m) => m.pending) || newest?.author === "merchant" || !staffReplied;
      if (waitingOnStaff) return;
      endChatRef.current();
    }, 10_000);
    return () => clearInterval(iv);
  }, [ticket, closed, server, local]);

  // Free-text messages go to support silently: no automatic bot reply, the widget waits
  // for a real staff answer from the admin help inbox.

  // Merged thread: local bot/setup messages + server conversation, oldest first.
  // The visitor's own lines live in both; keep the local copy only.
  const localUserBodies = new Set(local.filter((m) => m.kind === "user").map((m) => m.body));
  const messages: ChatMsg[] = [
    ...local,
    ...(server?.messages ?? [])
      .filter((m) => m.author !== "merchant" || !localUserBodies.has(m.body))
      .map((m): ChatMsg => {
        const at = Date.parse(m.at);
        return {
          id: `s-${m.at}-${m.body.length}`,
          kind: m.author === "merchant" ? "user" : m.author === "system" ? "sys" : "support",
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
        kind: "sys",
        body: `أنت بتتكلم مع ${staffLabel} من دعم المنصة.`,
        at: firstStaff.at - 1,
      });
    }
  }

  // The رد آلي label shows once, at the very top of the bot section, and goes away when support joins.
  const firstBotId = staffLabel ? null : (messages.find((m) => m.kind === "bot")?.id ?? null);

  useEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages.length, typing, open, view, awaiting, intakeShown]);

  // The intake field appears only after the bot's question bubble is on screen (a short beat
  // later), never before it. While the bot is typing, the field stays hidden.
  useEffect(() => {
    if (!awaiting || typing) {
      setIntakeShown(false);
      return;
    }
    if (intakeTimer.current) clearTimeout(intakeTimer.current);
    intakeTimer.current = setTimeout(() => setIntakeShown(true), 450);
    return () => {
      if (intakeTimer.current) clearTimeout(intakeTimer.current);
    };
  }, [awaiting, typing]);

  useEffect(() => () => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    if (optionsTimer.current) clearTimeout(optionsTimer.current);
  }, []);

  // The bubble is on every page, storefronts included (owner ask, 2 Dec 2026); only
  // the admin board and the customer tracking page stay without it.
  if (IS_DEMO || pathname.startsWith("/admin") || pathname.startsWith("/track/")) {
    return null;
  }

  function botReply(body: string, chips?: string[], delayMs: number = TYPING_MS) {
    // Every options group ends with a direct "talk to support" choice.
    if (chips && !chips.includes(CONTACT_ID)) chips = [...chips, CONTACT_ID];
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) {
      setLocal((l) => [...l, botMsg(body, chips)]);
      playMessageSound(true);
      return;
    }
    setTyping(true);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      setTyping(false);
      setLocal((l) => [...l, botMsg(body, chips)]);
      playMessageSound(true);
    }, delayMs);
  }

  // Welcome stage: the welcome bubble shows alone first, then about two seconds later the
  // problem options arrive below it (typing indicator meanwhile). The options then stay.
  function welcomeWithOptions(text: string, delayMs: number = TYPING_MS) {
    botReply(text, undefined, delayMs);
    if (optionsTimer.current) clearTimeout(optionsTimer.current);
    optionsTimer.current = setTimeout(() => {
      botReply(optionsMsg().body, optionsMsg().chips, INTAKE_TYPING_MS);
    }, delayMs);
  }

  function activate(t: Stored | null) {
    writeActive(t);
    setTicket(t);
    setServer(null);
    setClosed(false);
    setAwaiting(null);
    setIntake(false);
    setDraft("");
    setHandoffName(null);
    setPendingName(t?.name ?? "");
    setPendingPhone(t?.phone ?? "");
    let chat = readLocalChat(t?.id ?? null);
    if (chat.length === 0 && !t) {
      chat = startFresh();
    }
    setLocal(chat);
    setView("chat");
    if (t) loadThread(t, true);
    requestAnimationFrame(() => composerRef.current?.focus());
  }

  function openPanel() {
    unlockSound();
    const t = readActive();
    setTicket(t);
    setUnread(0);
    try {
      localStorage.setItem("orderly.help.seen", String(Date.now()));
    } catch {
      /* non-critical */
    }
    let chat = readLocalChat(t?.id ?? null);
    if (chat.length === 0 && !t) {
      chat = startFresh();
    } else if (!t) {
      try {
        const saved = JSON.parse(chatStore()?.getItem(INTAKE_KEY) ?? "null") as { awaiting?: unknown; intake?: unknown; name?: unknown; phone?: unknown } | null;
        if (saved && (saved.awaiting === "name" || saved.awaiting === "phone")) {
          setAwaiting(saved.awaiting);
          setIntake(saved.intake === true);
          if (typeof saved.name === "string") setPendingName(saved.name.slice(0, 60));
          if (typeof saved.phone === "string") setPendingPhone(saved.phone.slice(0, 30));
        }
      } catch {
        /* unreadable: the visitor can still use the chat options */
      }
    }
    if (t?.name) setPendingName(t.name);
    if (t?.phone) setPendingPhone(t.phone);
    setLocal(chat);
    setView("chat");
    setOpen(true);
    requestAnimationFrame(() => composerRef.current?.focus());
    if (t) loadThread(t, true);
  }

  async function openList() {
    setView("list");
    const list = readList();
    setTicketList(list);
    const entries = await Promise.all(
      list.map(async (t) => {
        try {
          const res = await fetch(`/api/help/${t.id}`, { cache: "no-store", headers: { "x-help-claim": t.claim } });
          const data = (await res.json()) as { ticket?: ServerThread };
          return data.ticket ? ([t.id, data.ticket] as const) : null;
        } catch {
          return null;
        }
      }),
    );
    const map: Record<string, ServerThread> = {};
    for (const e of entries) if (e) map[e[0]] = e[1];
    setListThreads(map);
  }

  function startNew() {
    // A new conversation opens exactly like the first time: no leftover draft state.
    try {
      chatStore()?.removeItem(CHAT_NEW_KEY);
    } catch {
      /* non-critical */
    }
    activate(null);
  }

  // Dedicated intake steps: one input + its own confirm button per step (name, then registered
  // phone). The bot replies about two seconds after each confirm, typing indicator shown.
  function confirmIntake() {
    const text = intakeDraft.trim();
    if (!text || busy) return;
    if (awaiting === "name") {
      const name = cleanHelpName(text);
      if (!name) {
        botReply("اكتب اسم صحيح (حرفين على الأقل).", undefined, INTAKE_TYPING_MS);
        return;
      }
      setLocal((l) => [...l, userMsg(text)]);
      setIntakeDraft(readVisitorId()?.phone ?? "");
      setPendingName(name);
      setAwaiting("phone");
      const firstName = name.split(/\s+/)[0].slice(0, 30);
      botReply(intake ? `تشرفنا يا ${firstName}! رقم تليفونك المسجل على الموقع؟` : "تشرفنا! ورقم تليفونك؟ عشان نقدر نرد عليك لو المحادثة اتقفلت.", undefined, INTAKE_TYPING_MS);
      return;
    }
    if (awaiting === "phone") {
      const phone = cleanHelpPhone(text);
      if (!phone) {
        botReply("اكتب رقم تليفون صحيح (٨ أرقام على الأقل).", undefined, INTAKE_TYPING_MS);
        return;
      }
      setLocal((l) => [...l, userMsg(text)]);
      setIntakeDraft("");
      setAwaiting(null);
      const pending = local.filter((m) => m.pending).map((m) => m.body);
      if (intake) {
        setIntake(false);
        setPendingPhone(phone);
        const name = pendingName || "زائر";
        writeVisitorId({ name, phone });
        if (pending.length > 0) {
          void createTicket(name, phone, pending[pending.length - 1]);
        } else {
          welcomeWithOptions(`تمام يا ${name.split(/\s+/)[0].slice(0, 30)}! ${brandRef.current.welcome || GREETING}`, INTAKE_TYPING_MS);
        }
        return;
      }
      const first = pending[pending.length - 1] ?? "محتاج مساعدة من فريق الدعم.";
      void createTicket(pendingName || ticket?.name || "زائر", phone, first);
    }
  }

  // The only two doors to a human: the "كلّم فريق الدعم" chip, or the visitor typing an
  // explicit request for one. Both land here; identity comes from the intake questions.
  function requestContact() {
    const id = readVisitorId();
    const knownName = (pendingName || id?.name || "").trim();
    const knownPhone = (pendingPhone || id?.phone || "").trim();
    if (knownName && knownPhone) {
      void createTicket(knownName, knownPhone, "محتاج مساعدة من فريق الدعم.");
    } else if (knownName) {
      setAwaiting("phone");
      botReply("حاضر! قبل ما أوصلك بفريق الدعم: رقم تليفونك؟");
    } else {
      setAwaiting("name");
      botReply("حاضر! قبل ما أوصلك بفريق الدعم: اسمك إيه؟");
    }
  }

  function tapNode(node: TreeNode) {
    // After the transfer to support the bot stays completely silent for the rest of the
    // conversation - option taps included. Only staff replies appear from here on.
    if (ticket) return;
    setLocal((l) => [...l, userMsg(node.label)]);
    if (node.contact) {
      requestContact();
      return;
    }
    if (node.children) {
      botReply("اختار المشكلة بالظبط:", node.children.map((c) => c.id));
      return;
    }
    botReply(node.answer ?? "اكتب سؤالك هنا وفريق الدعم هيرد عليك.", [CONTACT_ID]);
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
      setTicketList((list) => {
        const next = [...list.filter((x) => x.id !== t.id), t];
        writeList(next);
        return next;
      });
      writeActive(t);
      // The intake segment moved into the ticket's own thread: a later "new chat" must start empty.
      try {
        chatStore()?.removeItem(CHAT_NEW_KEY);
      } catch {
        /* non-critical */
      }
      // The whole conversation so far stays visible above the transfer line.
      setTicket(t);
      setServer(null);
      setClosed(false);
      const supportName = brandRef.current.name || supportNameFor(t.id);
      setLocal((l) => [...l.map((m) => (m.pending ? { ...m, pending: false } : m)), sysMsg(`تم تحويل لـ ${supportName} من الدعم`)]);
      setHandoffName(supportName);
      writeSupportName(t.id, supportName);
      await loadThread(t, true);
    } catch {
      setLocal((l) => l.filter((m) => !m.pending));
      botReply("حصلت مشكلة في الاتصال، جرب تاني.");
    } finally {
      setBusy(false);
    }
  }

  // A quiet conversation only CLOSES itself (idle path): the visitor keeps the thread.
  async function idleClose() {
    if (!ticket || closed || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/help/${ticket.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claim: ticket.claim, close: true }),
      });
      if (res.ok) {
        // the server appends the closing line itself; we just reflect the state
        setClosed(true);
        await loadThread(ticket, true);
      } else {
        // automatic close: no message to the visitor, retry quietly in ~30s
        activityRef.current = Date.now() - IDLE_CLOSE_MS + 30_000;
      }
    } catch {
      activityRef.current = Date.now() - IDLE_CLOSE_MS + 30_000;
    } finally {
      setBusy(false);
    }
  }

  // The visitor's own end button: a normal close, nothing more (owner ask, 2 Dec 2026).
  // The thread stays visible on this device; the daily retention sweep clears it server-side.
  async function endChat() {
    if (!ticket || closed || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/help/${ticket.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claim: ticket.claim, close: true }),
      });
      if (res.ok) {
        // the server appends the closing line itself; we just reflect the state
        setClosed(true);
        await loadThread(ticket, true);
      } else {
        botReply("تعذر إنهاء المحادثة، جرب تاني.");
      }
    } catch {
      botReply("حصلت مشكلة في الاتصال، جرب تاني.");
    } finally {
      setBusy(false);
    }
  }

  function dropStored(id: string) {
    setTicketList((list) => {
      const next = list.filter((x) => x.id !== id);
      writeList(next);
      return next;
    });
    setListThreads((threads) => {
      const next = { ...threads };
      delete next[id];
      return next;
    });
  }

  // The X on an ended conversation: hard-deletes it on the server (messages included)
  // and drops it from this device's list, so no ended chats are left visible anywhere.
  async function deleteThread(t: Stored) {
    if (!window.confirm("حذف المحادثة دي نهائيًا؟ مش هتقدر ترجعها.")) return;
    try {
      await fetch(`/api/help/${t.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claim: t.claim, delete: true }),
      });
    } catch {
      /* offline: the server sweep still clears it after retention; remove locally either way */
    }
    dropStored(t.id);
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
      botReply(intake ? `تشرفنا يا ${name}! رقم تليفونك المسجل على الموقع؟` : "تشرفنا! ورقم تليفونك؟ عشان نقدر نرد عليك لو المحادثة اتقفلت.");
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
      if (intake) {
        // First-contact intake done: save the identity, then welcome + problem options.
        setIntake(false);
        setPendingPhone(phone);
        const name = pendingName || "زائر";
        writeVisitorId({ name, phone });
        const pending = local.filter((m) => m.pending).map((m) => m.body);
        if (pending.length > 0) {
          await createTicket(name, phone, pending[pending.length - 1]);
        } else {
          welcomeWithOptions(`تمام يا ${name}! ${brandRef.current.welcome || GREETING}`);
        }
        return;
      }
      const pending = local.filter((m) => m.pending).map((m) => m.body);
      const first = pending[pending.length - 1] ?? "محتاج مساعدة من فريق الدعم.";
      await createTicket(pendingName || ticket?.name || "زائر", phone, first);
      return;
    }

    // A normal message.
    if (!ticket) {
      // No ticket yet: the bot answers first and free text never opens a ticket on its
      // own (owner decision 2026-12-01). Support gets involved only on an explicit ask.
      setLocal((l) => [...l, userMsg(text)]);
      if (wantsHuman(text)) {
        requestContact();
        return;
      }
      const hit = matchFaq(text);
      if (hit) {
        botReply(hit.answer ?? "", [CONTACT_ID]);
        return;
      }
      botReply("لسه مش لاقي رد جاهز على سؤالك ده. اختار أقرب موضوع من دول، أو كلّم فريق الدعم:", [...TREE.map((n) => n.id), CONTACT_ID]);
      return;
    }

    if (closed) {
      // Closed conversations are read-only: the composer is replaced by a
      // "new conversation" button, so this should be unreachable.
      return;
    }

    setLocal((l) => [...l, userMsg(text, true)]);
    setBusy(true);
    // A short "تمام خلاص" style message is the customer saying goodbye: deliver it first,
    // then close the conversation (owner ask 2026-12-01).
    const doneAfter = isDoneSignal(text);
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
      if (doneAfter) setTimeout(() => endChatRef.current(), 300);
    }
  }



  function optionsRow(ids: string[]) {
    const nodes = ids.map((id) => NODE_INDEX[id]).filter((n): n is TreeNode => Boolean(n));
    if (nodes.length === 0) return null;
    // Options stack strictly one per row, aligned in a single column.
    return (
      <div className="flex flex-col items-stretch gap-1.5">
        {nodes.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => tapNode(n)}
            disabled={typing}
            className="w-full rounded-full border border-brand-300 bg-brand-50 px-3 py-1.5 text-center text-[12px] font-semibold text-brand-700 transition hover:bg-brand-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {n.label}
          </button>
        ))}
      </div>
    );
  }

  return (
    <>
      {open ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="دعم Orderly"
          className="fixed bottom-3 left-3 right-3 z-50 sm:bottom-24 sm:left-5 sm:right-auto sm:w-[380px]"
        >
          <div className="flex h-[min(85dvh,620px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_20px_48px_-16px_rgba(15,23,42,.30),0_6px_18px_-8px_rgba(15,23,42,.16)] sm:h-[min(600px,80vh)]">
            {/* Header: the support name replaces the title once support actually replies. */}
            <div className="flex items-center gap-2 border-b border-slate-100 bg-white px-4 py-3">
              {view === "chat" && ticketList.length > 0 && (
                <button
                  type="button"
                  onClick={openList}
                  aria-label="رجوع لكل المحادثات"
                  title="رجوع لكل المحادثات"
                  className="rounded-lg p-1 text-ink-mute transition hover:bg-slate-100 hover:text-ink"
                >
                  <ArrowRight className="h-5 w-5" />
                </button>
              )}
              {view === "chat" && <OrderlyAvatar className="h-7 w-7" />}
              <p className="flex-1 text-sm font-bold text-ink">{view === "list" ? "محادثاتك" : (staffLabel ?? handoffName ?? readSupportName(ticket?.id) ?? "دعم Orderly")}</p>
              {ticket && !closed && (
                <button
                  type="button"
                  onClick={endChat}
                  disabled={busy}
                  title="إنهاء المحادثة"
                  className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11.5px] font-bold text-ink-mute transition hover:bg-slate-100 hover:text-ink disabled:opacity-50"
                >
                  إنهاء
                </button>
              )}
              {view === "list" && (
                <button
                  type="button"
                  onClick={() => setView("chat")}
                  aria-label="رجوع للمحادثة"
                  title="رجوع للمحادثة"
                  className="rounded-lg p-1 text-ink-mute transition hover:bg-slate-100 hover:text-ink"
                >
                  <MessageCircle className="h-4.5 w-4.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  // After an ended conversation, X resets to a fresh empty chat
                  // (owner ask, 2 Dec 2026); during an open one it just closes the panel.
                  if (view === "chat" && closed) {
                    startNew();
                  } else {
                    setOpen(false);
                  }
                }}
                aria-label="إغلاق"
                className="rounded-lg p-1 text-ink-mute transition hover:bg-slate-100 hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {view === "list" ? (
              /* Conversations list, WhatsApp-style: old threads stay readable, closed ones marked. */
              <div className="relative flex-1 overflow-y-auto overscroll-contain">
                {ticketList.length === 0 ? (
                  <p className="py-12 text-center text-[13px] text-ink-mute">مفيش محادثات سابقة</p>
                ) : (
                  ticketList
                    .slice()
                    .reverse()
                    .map((t) => {
                      const th = listThreads[t.id];
                      const last = th?.messages[th.messages.length - 1];
                      const supportName = th?.messages.find((m) => m.author !== "merchant" && m.label)?.label ?? readSupportName(t.id) ?? "دعم Orderly";
                      const isClosed = th?.status === "closed";
                      const isCurrent = ticket?.id === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => activate(t)}
                          className={cn(
                            "flex w-full items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 text-start transition hover:bg-slate-50",
                            isCurrent && "bg-brand-50",
                          )}
                        >
                          <OrderlyAvatar className="h-10 w-10" />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-[13.5px] font-bold text-ink">{supportName}</span>
                              <span className="shrink-0 text-[10.5px] font-semibold text-slate-500">{last ? fmtTime(Date.parse(last.at)) : ""}</span>
                            </span>
                            <span className="mt-0.5 flex items-center justify-between gap-2">
                              <span className="truncate text-[12px] font-medium text-ink-soft">{last ? last.body : "محادثة مع الدعم"}</span>
                              {isClosed ? (
                                <span className="flex shrink-0 items-center gap-1">
                                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10.5px] font-bold text-slate-700">{DONE_LINE}</span>
                                  <span
                                    role="button"
                                    tabIndex={0}
                                    aria-label="حذف المحادثة نهائيًا"
                                    title="حذف المحادثة نهائيًا"
                                    className="grid h-6 w-6 place-items-center rounded-full text-ink-mute transition hover:bg-rose-50 hover:text-rose-600"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void deleteThread(t);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter" || e.key === " ") {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        void deleteThread(t);
                                      }
                                    }}
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </span>
                                </span>
                              ) : isCurrent ? (
                                <Check className="h-3.5 w-3.5 shrink-0 text-brand-600" aria-label="المحادثة الحالية" />
                              ) : null}
                            </span>
                          </span>
                        </button>
                      );
                    })
                )}
                {/* New conversation, like WhatsApp's green plus. Locked while a conversation is
                    still open: the visitor ends it first, then starts a new one. */}
                {ticket && !closed && (
                  <span className="absolute bottom-[4.75rem] left-4 max-w-[230px] rounded-lg bg-white/95 px-2.5 py-1.5 text-[11px] font-bold leading-4 text-ink-mute shadow">
                    {NEW_CHAT_LOCKED_NOTE}
                  </span>
                )}
                <button
                  type="button"
                  onClick={startNew}
                  disabled={Boolean(ticket && !closed)}
                  aria-label="محادثة جديدة"
                  title="محادثة جديدة"
                  className="absolute bottom-4 left-4 grid h-12 w-12 place-items-center rounded-full bg-[#157f3c] text-white shadow-lift transition hover:scale-[1.05] hover:bg-[#0f6a31] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
                >
                  <Plus className="h-6 w-6" />
                </button>
                {waLink && (
                  <a
                    href={waLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="كلّمنا على واتساب (بيفتح واتساب)"
                    title="كلّمنا على واتساب (بيفتح واتساب)"
                    className="absolute bottom-4 right-4 grid h-12 w-12 place-items-center rounded-full border border-slate-200 bg-white text-[#157f3c] shadow-lift transition hover:scale-[1.05] hover:bg-slate-50"
                  >
                    <svg viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6" aria-hidden>
                      <path d="M12.04 2a9.9 9.9 0 0 0-8.4 15.2L2 22l4.9-1.6A9.9 9.9 0 1 0 12.04 2Zm0 1.8a8.1 8.1 0 1 1-4.1 15.1l-.3-.2-2.9 1 1-2.9-.2-.3a8.1 8.1 0 0 1 6.5-12.7Zm-3 3.7c-.2 0-.5 0-.7.3-.2.3-.9.9-.9 2.1s.9 2.4 1 2.6c.1.2 1.8 2.8 4.4 3.9 2.2.9 2.6.7 3.1.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.6-.3l-2-1c-.3-.1-.5-.2-.7.1l-1 1.2c-.2.2-.4.3-.7.1a8.6 8.6 0 0 1-2.6-1.6 9.7 9.7 0 0 1-1.8-2.2c-.2-.3 0-.5.1-.6l.5-.6c.2-.2.2-.4.3-.6.1-.2 0-.4 0-.6l-.9-2.1c-.2-.5-.4-.5-.7-.5h-.6Z"/>
                    </svg>
                  </a>
                )}
              </div>
            ) : (
              <>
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
                    {m.kind === "sys" ? (
                      <div className="flex items-center gap-2 py-1" aria-hidden>
                        <span className="h-px flex-1 bg-slate-200" />
                        <span className="text-[10.5px] font-semibold text-ink-mute">{m.body}</span>
                        <span className="h-px flex-1 bg-slate-200" />
                      </div>
                    ) : (
                    <div className={cn("flex", m.kind === "user" ? "justify-start" : "justify-end")}>
                      <div className="max-w-[85%] space-y-1.5">
                        {m.kind === "support" && (
                          <p className="px-1 text-[12px] font-bold text-slate-600">{m.label ?? "فريق الدعم"}</p>
                        )}
                        <div
                          className={cn(
                            "rounded-2xl px-3.5 py-2.5 text-[13px] leading-6",
                            m.kind === "user" && "rounded-br-md bg-brand-600 text-white",
                            m.kind === "bot" && "rounded-bl-md bg-slate-100 text-ink",
                            m.kind === "support" && "rounded-bl-md border border-brand-200 bg-brand-50 text-ink",
                            m.pending && "opacity-70",
                          )}
                        >
                          {m.kind === "bot" && m.id === firstBotId && (
                            <p className="mb-0.5 flex items-center gap-1 text-[11px] font-bold text-ink-mute">
                              <Bot className="h-3.5 w-3.5" />
رد آلي
                            </p>
                          )}
                          <p className="whitespace-pre-wrap">{m.body}</p>
                          <p className={cn("mt-1 text-[10.5px]", m.kind === "user" ? "text-white/70" : "text-ink-mute")}>
                            <time dateTime={new Date(m.at).toISOString()}>{fmtTime(m.at)}</time>
                          </p>
                        </div>
                        {m.kind === "bot" && m.chips && optionsRow(m.chips)}
                      </div>
                    </div>
                    )}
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

                  {/* Intake asks its questions inside the thread: the field lives in the
                      conversation itself, with its confirm button right under it. The bottom
                      composer stays out of it entirely while a question is open. */}
                  {(awaiting === "name" || awaiting === "phone") && !closed && intakeShown && (
                    <form
                      className="flex justify-end"
                      onSubmit={(e) => {
                        e.preventDefault();
                        confirmIntake();
                      }}
                    >
                      <div className="w-full max-w-[85%] space-y-2 rounded-2xl rounded-bl-md border border-slate-200 bg-white p-3 shadow-sm">
                        <input
                          value={intakeDraft}
                          onChange={(e) => setIntakeDraft(e.target.value)}
                          inputMode={awaiting === "phone" ? "tel" : "text"}
                          maxLength={awaiting === "phone" ? 20 : 60}
                          autoFocus
                          autoComplete={awaiting === "name" ? "name" : "tel"}
                          aria-label={awaiting === "name" ? "اسمك" : "رقم تليفونك المسجل"}
                          placeholder={awaiting === "name" ? "اكتب اسمك هنا" : "اكتب رقم تليفونك المسجل هنا"}
                          className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-[16px] text-ink placeholder:text-ink-mute focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                        />
                        <button
                          type="submit"
                          disabled={!intakeDraft.trim() || busy}
                          aria-disabled={!intakeDraft.trim() || busy}
                          className="h-11 w-full rounded-xl bg-brand-600 text-sm font-bold text-white transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          تأكيد
                        </button>
                      </div>
                    </form>
                  )}

                  {closed && (
                    <div className="flex items-center gap-2 py-1" aria-hidden>
                      <span className="h-px flex-1 bg-slate-200" />
                      <span className="text-[11px] font-bold text-ink-mute">{DONE_LINE}</span>
                      <span className="h-px flex-1 bg-slate-200" />
                    </div>
                  )}
                </div>

                {/* A closed conversation is over for good: no composer, just the way into a
                    fresh conversation. During intake the bottom bar disappears too - the
                    question's field lives inside the thread itself, not in the composer. */}
                {closed ? (
                  <div className="border-t border-slate-100 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                    <button
                      type="button"
                      onClick={startNew}
                      className="h-11 w-full rounded-xl bg-brand-600 text-sm font-bold text-white transition hover:bg-brand-700"
                    >
                      ابدأ محادثة جديدة
                    </button>
                  </div>
                ) : awaiting === "name" || awaiting === "phone" ? null : (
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
                      rows={3}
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
              </>
            )}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={openPanel}
          aria-label="افتح محادثة الدعم"
          className={`fixed left-5 z-40 ${pathname.startsWith("/dashboard/orders/") ? "bottom-24" : "bottom-5"} flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-[#157f3c] px-4 py-3 text-[13px] font-bold text-white shadow-lift transition hover:scale-[1.03] hover:bg-[#0f6a31]`}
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
