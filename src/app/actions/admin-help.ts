"use server";

import { supabaseServer } from "@/lib/supabase/server";
import { enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { uuidSchema } from "@/lib/validation";
import { cleanHelpBody } from "@/lib/help";
import type { HelpAuthor, HelpTicketMessage, HelpTicketStatus, HelpTicketSummary, Result } from "@/lib/types";

/**
 * Help desk admin actions.
 *
 * Same access model as admin.ts: the server check below is only the first layer.
 * Every RPC here calls assert_admin_aal2() inside the database, so a missing or
 * wrong check here cannot open the door. Nothing in this file uses the service role.
 * The requireAdmin copy stays local (like admin.ts) because a "use server" module
 * can only export async actions with serializable inputs and outputs.
 */
type AdminContext = {
  user: Awaited<ReturnType<typeof supabaseServer>>;
  actorId: string;
};

async function requireAdmin(): Promise<{ error: string; code?: string } | AdminContext> {
  const supabase = await supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "يجب تسجيل الدخول" };

  const { data: access } = await supabase.rpc("admin_access");
  const state = (access ?? {}) as { admin?: boolean; aal?: string; jwt_aal?: string; totp_enforced?: boolean; totp_enrolled?: boolean };
  if (!state.admin) return { error: "غير مصرح لك بالدخول للوحة الإدارة" };

  // While TOTP enforcement is on, only the token\'s own aal2 counts — the emailed code is not enough.
  const effectiveAal = state.totp_enforced ? state.jwt_aal ?? "aal1" : state.aal;
  if (effectiveAal !== "aal2") {
    let enrolled = state.totp_enrolled;
    if (enrolled === undefined) {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      enrolled = (factors?.totp ?? []).some((factor) => factor.status === "verified");
    }
    if (!enrolled) {
      return {
        error: "لازم تفعّل التحقق بخطوتين لحساب الإدارة قبل أي عملية إدارية",
        code: "mfa_enroll",
      };
    }
    return { error: "أكمل خطوة التحقق بخطوتين قبل أي عملية إدارية", code: "mfa_required" };
  }

  const limited = await enforceRateLimit("admin-action", user.id, 120, 60 * 1000);
  if (!limited.ok) return tooMany(limited);

  return { user: supabase, actorId: user.id };
}

function translateHelpError(message: string) {
  if (message.includes("totp_enrollment_required"))
    return "لازم تفعّل التحقق بخطوتين لحساب الإدارة قبل أي عملية إدارية";
  if (message.includes("mfa_required")) return "أكمل خطوة التحقق بخطوتين قبل أي عملية إدارية";
  if (message.includes("forbidden")) return "غير مصرح لك بالعملية دي";
  if (message.includes("not_authenticated")) return "يجب تسجيل الدخول";
  if (message.includes("not_found")) return "التذكرة غير موجودة";
  if (message.includes("invalid_body")) return "الرسالة غير صالحة";
  if (message.includes("invalid_author")) return "نوع المرسل غير صالح";
  return "تعذر تنفيذ العملية، جرب تاني";
}

type RpcMessage = { author?: unknown; label?: unknown; body?: unknown; at?: unknown };
type RpcTicket = {
  id?: unknown;
  name?: unknown;
  phone?: unknown;
  topic?: unknown;
  status?: unknown;
  last_message_at?: unknown;
  unread?: unknown;
  writer?: unknown;
  messages?: unknown;
};

const AUTHORS: HelpAuthor[] = ["merchant", "admin", "assistant", "note", "system"];
const STATUSES: HelpTicketStatus[] = ["waiting_support", "answered", "closed"];

function mapMessage(raw: RpcMessage): HelpTicketMessage | null {
  if (typeof raw.body !== "string" || typeof raw.at !== "string") return null;
  const author = AUTHORS.find((a) => a === raw.author);
  if (!author) return null;
  return {
    author,
    label: typeof raw.label === "string" && raw.label ? raw.label : null,
    body: raw.body,
    at: raw.at,
  };
}

function mapTicket(raw: RpcTicket): HelpTicketSummary | null {
  if (typeof raw.id !== "string") return null;
  const status = STATUSES.find((s) => s === raw.status) ?? "waiting_support";
  const messages = Array.isArray(raw.messages)
    ? raw.messages.map((m) => mapMessage((m ?? {}) as RpcMessage)).filter((m): m is HelpTicketMessage => m !== null)
    : [];
  return {
    id: raw.id,
    name: typeof raw.name === "string" ? raw.name : "",
    phone: typeof raw.phone === "string" ? raw.phone : "",
    topic: typeof raw.topic === "string" ? raw.topic : "",
    status,
    lastMessageAt: typeof raw.last_message_at === "string" ? raw.last_message_at : "",
    unread: typeof raw.unread === "number" ? raw.unread : 0,
    writer: raw.writer === "merchant" || raw.writer === "customer" ? raw.writer : "visitor",
    messages,
  };
}

export async function listHelpTicketsAction(): Promise<Result<HelpTicketSummary[]>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const { data, error } = await ctx.user.rpc("help_list_tickets", { p_limit: 50 });
  if (error) return { ok: false, error: translateHelpError(error.message) };
  const rows = Array.isArray(data) ? (data as RpcTicket[]) : [];
  return { ok: true, data: rows.map(mapTicket).filter((t): t is HelpTicketSummary => t !== null) };
}

/** Replies to a merchant. The label is who answered (shown to the merchant with the reply). */
export async function replyHelpTicketAction(ticketId: string, body: string, label: string, kind: "admin" | "assistant"): Promise<Result<null>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const id = uuidSchema.safeParse(ticketId);
  const message = cleanHelpBody(body);
  const cleanLabel = label.replace(/[\r\n\t]+/g, " ").trim().slice(0, 60);
  if (!id.success) return { ok: false, error: "التذكرة غير موجودة" };
  if (!message) return { ok: false, error: "اكتب الرد الأول" };
  if (!cleanLabel) return { ok: false, error: "اكتب اسمك عشان يظهر مع الرد" };
  if (kind !== "admin" && kind !== "assistant") return { ok: false, error: "نوع المرسل غير صالح" };

  const { error } = await ctx.user.rpc("help_admin_reply", { p_ticket: id.data, p_body: message, p_label: cleanLabel, p_author: kind });
  if (error) return { ok: false, error: translateHelpError(error.message) };
  return { ok: true, data: null };
}

/** Marks a ticket read when the admin opens it. */
export async function markHelpTicketReadAction(ticketId: string): Promise<Result<null>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const id = uuidSchema.safeParse(ticketId);
  if (!id.success) return { ok: false, error: "التذكرة غير موجودة" };

  const { error } = await ctx.user.rpc("help_admin_mark_read", { p_ticket: id.data });
  if (error) return { ok: false, error: translateHelpError(error.message) };
  return { ok: true, data: null };
}

/** Internal note: saved on the ticket, never shown to the merchant. */
export async function noteHelpTicketAction(ticketId: string, body: string): Promise<Result<null>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const id = uuidSchema.safeParse(ticketId);
  const note = cleanHelpBody(body);
  if (!id.success) return { ok: false, error: "التذكرة غير موجودة" };
  if (!note) return { ok: false, error: "اكتب الملاحظة الأول" };

  const { error } = await ctx.user.rpc("help_admin_note", { p_ticket: id.data, p_body: note });
  if (error) return { ok: false, error: translateHelpError(error.message) };
  return { ok: true, data: null };
}

/** Deletes a finished ticket for good. Admin+AAL2 and the audit row are enforced inside the database. */
export async function deleteHelpTicketAction(ticketId: string): Promise<Result<null>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const id = uuidSchema.safeParse(ticketId);
  if (!id.success) return { ok: false, error: "التذكرة غير موجودة" };

  const { error } = await ctx.user.rpc("help_admin_delete", { p_ticket: id.data });
  if (error) return { ok: false, error: translateHelpError(error.message) };
  return { ok: true, data: null };
}

/** Closes a finished conversation or renews a closed one. */
export async function setHelpTicketStatusAction(ticketId: string, status: HelpTicketStatus): Promise<Result<null>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const id = uuidSchema.safeParse(ticketId);
  if (!id.success) return { ok: false, error: "التذكرة غير موجودة" };
  if (!STATUSES.includes(status)) return { ok: false, error: "حالة غير صالحة" };

  const { error } = await ctx.user.rpc("help_admin_set_status", { p_ticket: id.data, p_status: status });
  if (error) return { ok: false, error: translateHelpError(error.message) };
  return { ok: true, data: null };
}

/** Ends a conversation with a closing line the visitor can read, then closes it (migration 0085). */
export async function endHelpTicketAction(ticketId: string, text: string): Promise<Result<null>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };

  const id = uuidSchema.safeParse(ticketId);
  if (!id.success) return { ok: false, error: "التذكرة غير موجودة" };
  const clean = typeof text === "string" ? text.trim() : "";
  if (clean.length < 1 || clean.length > 200) return { ok: false, error: "اكتب سطر الإنهاء (حتى 200 حرف)" };

  const { error } = await ctx.user.rpc("help_admin_end", { p_ticket: id.data, p_text: clean });
  if (error) return { ok: false, error: translateHelpError(error.message) };
  return { ok: true, data: null };
}

/** Saves this device's web-push subscription (admin + AAL2 enforced inside the database). */
export async function savePushSubscriptionAction(input: { endpoint: string; p256dh: string; auth: string }): Promise<Result<null>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };
  const endpoint = typeof input?.endpoint === "string" ? input.endpoint.slice(0, 500) : "";
  const p256dh = typeof input?.p256dh === "string" ? input.p256dh.slice(0, 200) : "";
  const auth = typeof input?.auth === "string" ? input.auth.slice(0, 100) : "";
  const { error } = await ctx.user.rpc("admin_save_push_subscription", { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth });
  if (error) return { ok: false, error: "تعذر تفعيل الإشعارات، جرب تاني" };
  return { ok: true, data: null };
}

/** Removes this device's web-push subscription. */
export async function dropPushSubscriptionAction(endpoint: string): Promise<Result<null>> {
  const ctx = await requireAdmin();
  if ("error" in ctx) return { ok: false, error: ctx.error };
  const { error } = await ctx.user.rpc("admin_drop_push_subscription", { p_endpoint: typeof endpoint === "string" ? endpoint.slice(0, 500) : "" });
  if (error) return { ok: false, error: "تعذر إيقاف الإشعارات، جرب تاني" };
  return { ok: true, data: null };
}
