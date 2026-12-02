import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { hashCode, newCode, pepperAvailable } from "@/lib/admin-code";
import { codeMail } from "@/lib/email-templates";
import { mailerConfigured, sendMail } from "@/lib/mailer";
import { serviceRpc } from "@/lib/supabase/server";
import { updateUser } from "@/lib/supabase/admin-user";

type Fail = { ok: false; error: string };
const SID = "reset";
const WRONG: Fail = { ok: false, error: "الكود غير صحيح أو انتهت صلاحيته" };

/**
 * Emails a reset code when the address belongs to a confirmed account. The answer is the same whether or not it does:
 * the 10 second wait is counted per address for everyone, so it says nothing about which addresses exist.
 */
export async function sendResetCode(email: string): Promise<{ ok: true } | Fail> {
  if (!pepperAvailable() || !mailerConfigured()) return { ok: false, error: "إرسال الكود لسه مش مفعّل على الخادم" };
  const key = email.trim().toLowerCase();
  const wait = await enforceRateLimit("reset-wait", key, 1, 10 * 1000);
  if (!wait.ok) return wait.reason === "limited" ? { ok: false, error: "استنى 10 ثواني قبل ما تطلب كود جديد" } : tooMany(wait);
  const daily = await enforceRateLimit("reset-code-day", "all", 150, 24 * 60 * 60 * 1000);
  if (!daily.ok) return { ok: false, error: "الخدمة مشغولة دلوقتي، جرب تاني بعد شوية" };
  const found = await serviceRpc("confirmed_user_by_email", { p_email: key });
  const userId = typeof found.data === "string" ? found.data : null;
  if (userId) {
    const code = newCode();
    const issued = await serviceRpc("issue_reset_code", { p_user: userId, p_hash: hashCode(code, userId, SID, process.env.ADMIN_CODE_PEPPER as string) });
    if (issued.data === "ok") {
      const mail = codeMail(code, "reset");
      await sendMail(key, mail.subject, mail.text, process.env, mail.html, false, "code").catch(() => false);
    }
  }
  return { ok: true };
}

const TICKET_MINUTES = 10;
export const RESET_TICKET_COOKIE = "orderly_reset";

const sign = (body: string, pepper: string) => createHmac("sha256", pepper).update(`reset-ticket:${body}`).digest("base64url");

/** A signed pass that says "this person proved the code for this account". It lives 10 minutes and is used once. */
export function makeResetTicket(userId: string, pepper: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ u: userId, e: now + TICKET_MINUTES * 60 * 1000, n: randomBytes(12).toString("hex") })).toString("base64url");
  return `${body}.${sign(body, pepper)}`;
}

export function readResetTicket(ticket: string | undefined, pepper: string, now = Date.now()): { userId: string; nonce: string } | null {
  if (!ticket || ticket.length > 400) return null;
  const [body, mac] = ticket.split(".");
  if (!body || !mac) return null;
  const want = Buffer.from(sign(body, pepper));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { u?: unknown; e?: unknown; n?: unknown };
    if (typeof data.u !== "string" || !/^[0-9a-f-]{36}$/.test(data.u) || typeof data.n !== "string" || typeof data.e !== "number" || data.e < now) return null;
    return { userId: data.u, nonce: data.n };
  } catch {
    return null;
  }
}

/** Step 2: checks the code on the server. A right code is spent and turns into a ticket for the password step. */
export async function verifyResetCode(email: string, code: string): Promise<{ ok: true; ticket: string } | Fail> {
  if (!pepperAvailable()) return { ok: false, error: "التحقق بالكود مش مفعّل على الخادم" };
  const pepper = process.env.ADMIN_CODE_PEPPER as string;
  const found = await serviceRpc("confirmed_user_by_email", { p_email: email.trim().toLowerCase() });
  if (typeof found.data !== "string") {
    hashCode(code, "00000000-0000-0000-0000-000000000000", SID, pepper); // same work as a real check
    return WRONG;
  }
  const userId = found.data;
  const result = await serviceRpc("check_reset_code", { p_user: userId, p_hash: hashCode(code, userId, SID, pepper) });
  if (result.data === "locked") return { ok: false, error: "محاولات كتير غلط. اطلب كود جديد." };
  if (result.data !== "ok") return WRONG;
  return { ok: true, ticket: makeResetTicket(userId, pepper) };
}

/** Step 3: sets the new password for the account in the ticket and signs it out everywhere. */
export async function setPasswordWithTicket(ticket: string | undefined, password: string): Promise<{ ok: true } | Fail> {
  if (!pepperAvailable()) return { ok: false, error: "التحقق بالكود مش مفعّل على الخادم" };
  const read = readResetTicket(ticket, process.env.ADMIN_CODE_PEPPER as string);
  if (!read) return { ok: false, error: "انتهت الجلسة. ابدأ من الأول واطلب كود جديد." };
  const once = await enforceRateLimit("reset-ticket", read.nonce, 1, TICKET_MINUTES * 60 * 1000);
  if (!once.ok) return { ok: false, error: "انتهت الجلسة. ابدأ من الأول واطلب كود جديد." };
  if (!(await updateUser(read.userId, { password }))) return { ok: false, error: "تعذر تغيير كلمة السر، اطلب كود جديد وجرب تاني" };
  await serviceRpc("revoke_user_sessions", { p_user: read.userId });
  return { ok: true };
}
