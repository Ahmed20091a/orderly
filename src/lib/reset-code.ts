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
      await sendMail(key, mail.subject, mail.text, process.env, mail.html).catch(() => false);
    }
  }
  return { ok: true };
}

/** Checks the code, sets the new password and signs the account out everywhere. */
export async function resetWithCode(email: string, code: string, password: string): Promise<{ ok: true } | Fail> {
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
  if (!(await updateUser(userId, { password }))) return { ok: false, error: "تعذر تغيير كلمة السر، اطلب كود جديد وجرب تاني" };
  await serviceRpc("revoke_user_sessions", { p_user: userId });
  return { ok: true };
}
