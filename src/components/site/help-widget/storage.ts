import type { ChatMsg, Stored, VisitorId } from "./types";

// Visitor chat state lives in localStorage: the conversation survives reloads, new tabs and
// browser restarts, so the visitor can always come back to it (owner decision 2026-12-01: keep
// the open conversation and never start a new one until the visitor ends the current one).
export const store = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
// Conversation text (bot lines, the visitor's own lines) is kept in sessionStorage only: it
// is gone when the tab closes. The real conversation lives on the server and is reloaded
// with the ticket id + claim, which are the only identity kept on the device (plus the name).
export const chatStore = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};
// The device identity (ticket id + claim secret, name) expires after 30 days without use.
export const IDENTITY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const TOUCHED_KEY = "orderly.help.touched.v1";
export function touchIdentity() {
  try {
    store()?.setItem(TOUCHED_KEY, String(Date.now()));
  } catch {
    /* private mode */
  }
}
/** Clears an expired device identity and any legacy chat text an older build left in localStorage. */
export function expireIdentity() {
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
export const OWNER_KEY = "orderly.help.owner.v1";
export const LIST_KEY = "orderly.help.list.v1";
export const ACTIVE_KEY = "orderly.help.v1";
export const CHAT_NEW_KEY = "orderly.help.chat.new";
export const chatKey = (ticketId: string | null) => (ticketId ? `orderly.help.chat.${ticketId}` : CHAT_NEW_KEY);

export function readList(): Stored[] {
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

export function readVisitorId(): VisitorId | null {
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

export function writeVisitorId(id: VisitorId) {
  try {
    localStorage.setItem("orderly.help.id.v1", JSON.stringify({ name: id.name }));
    touchIdentity();
  } catch {
    /* private mode */
  }
}

// The assigned support name, remembered per ticket so a reopened chat keeps it in the
// header and the conversations list even before any staff reply arrives on this device.
export const SUPPORT_NAME_KEY = "orderly.help.supportname.v1";
export function readSupportName(ticketId: string | null | undefined): string | null {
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
export function writeSupportName(ticketId: string, name: string) {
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

export function writeList(list: Stored[]) {
  try {
    store()?.setItem(LIST_KEY, JSON.stringify(list.slice(-20).map(({ id, claim, name }) => ({ id, claim, name }))));
    touchIdentity();
  } catch {
    /* private mode: list just is not persisted */
  }
}

export function readActive(): Stored | null {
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

export function writeActive(t: Stored | null) {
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

export function readLocalChat(ticketId: string | null): ChatMsg[] {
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
