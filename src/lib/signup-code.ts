import { enforceClientLimit, enforceRateLimit, tooMany } from "@/lib/rate-limit";
import { ACCOUNT_EXISTS } from "@/lib/account-messages";
import { hashCode, newCode, pepperAvailable } from "@/lib/admin-code";
import { domainReceivesMail } from "@/lib/email-dns";
import { canonicalEmail } from "@/lib/email-canon";
import { codeMail, noticeMail } from "@/lib/email-templates";
import { mailerConfigured, sendMail } from "@/lib/mailer";
import { serviceRpc } from "@/lib/supabase/server";
import { createPendingUser, updateUser } from "@/lib/supabase/admin-user";

type Fail = { ok: false; error: string };
const SID = "signup";

/** Emails a fresh code for an account that is not confirmed yet. */
export async function sendSignupCode(userId: string, email: string): Promise<{ ok: true } | Fail> {
  if (!pepperAvailable() || !mailerConfigured()) return { ok: false, error: "إرسال الكود لسه مش مفعّل على الخادم" };
  const limited = await enforceRateLimit("signup-code-send", canonicalEmail(email), 20, 60 * 60 * 1000);
  if (!limited.ok) return tooMany(limited);
  const daily = await enforceRateLimit("signup-code-day", "all", 150, 24 * 60 * 60 * 1000);
  if (!daily.ok) return { ok: false, error: "الخدمة مشغولة دلوقتي، جرب تاني بعد شوية" };
  const code = newCode();
  const hash = hashCode(code, userId, SID, process.env.ADMIN_CODE_PEPPER as string);
  const issued = await serviceRpc("issue_signup_code", { p_user: userId, p_hash: hash });
  if (issued.data === "cooldown") return { ok: false, error: "استنى 10 ثواني قبل ما تطلب كود جديد" };
  if (issued.error || issued.data !== "ok") return { ok: false, error: "تعذر إرسال الكود، جرب تاني" };
  const mail = codeMail(code, "signup");
  const sent = await sendMail(email, mail.subject, mail.text, process.env, mail.html, false, "code");
  return sent ? { ok: true } : { ok: false, error: "تعذر إرسال البريد، جرب تاني بعد شوية" };
}

/** Creates the account (or reuses an unconfirmed one for the same address) and emails the code. */
export async function beginEmailSignup(
  email: string,
  password: string,
  metadata: Record<string, string>,
): Promise<{ ok: true; userId: string } | Fail> {
  if (!(await domainReceivesMail(email))) return { ok: false, error: "الدومين بتاع البريد ده مش بيستقبل رسايل. راجع البريد وجرب تاني." };
  // Telling a visitor that an address has an account makes the form usable for guessing who is registered. So every
  // "already exists" answer counts against a tight limit per visitor and per address, and the owner gets an email.
  const existing = async (): Promise<Fail> => {
    const byClient = await enforceClientLimit("signup-exists", 6, 60 * 60 * 1000);
    if (!byClient.ok) return tooMany(byClient);
    const byEmail = await enforceRateLimit("signup-exists-acct", canonicalEmail(email), 5, 60 * 60 * 1000);
    if (!byEmail.ok) return tooMany(byEmail);
    const once = await enforceRateLimit("signup-existing-note", canonicalEmail(email), 1, 60 * 60 * 1000);
    if (once.ok && mailerConfigured()) {
      const mail = noticeMail("محاولة تسجيل ببريدك على Orderly", [["الحالة", "البريد ده عنده حساب بالفعل"]], "لو انت اللي حاولت، سجّل دخول أو استخدم \"نسيت كلمة السر\". لو مش انت، تجاهل الرسالة.");
      await sendMail(email, mail.subject, mail.text, process.env, mail.html).catch(() => false);
    }
    return { ok: false, error: ACCOUNT_EXISTS };
  };
  const failure: Fail = { ok: false, error: "تعذر إنشاء الحساب، جرب تاني" };
  // A confirmed account owns the mailbox: refuse. Unconfirmed attempts for it are replaced by this one.
  const prepared = await serviceRpc("prepare_signup_email", { p_email: email });
  if (prepared.error) return failure;
  if (prepared.data === "taken") return existing();
  const created = await createPendingUser(email, password, metadata);
  if (!created.ok) return created.exists ? existing() : failure;
  const userId = created.id;
  const sent = await sendSignupCode(userId, email);
  if (!sent.ok) return sent;
  return { ok: true, userId };
}

export type CodeCheck = { ok: true } | Fail;

export async function confirmWithCode(email: string, code: string): Promise<CodeCheck> {
  const wrong: Fail = { ok: false, error: "الكود غير صحيح أو انتهت صلاحيته" };
  if (!pepperAvailable()) return { ok: false, error: "التحقق بالكود مش مفعّل على الخادم" };
  const pending = await serviceRpc("unconfirmed_user_by_email", { p_email: email });
  if (typeof pending.data !== "string") return wrong;
  const hash = hashCode(code, pending.data, SID, process.env.ADMIN_CODE_PEPPER as string);
  const result = await serviceRpc("check_signup_code", { p_user: pending.data, p_hash: hash });
  if (result.data === "locked") return { ok: false, error: "محاولات كثيرة غلط. اطلب كود جديد." };
  if (result.data !== "ok") return wrong;
  return (await updateUser(pending.data, { email_confirm: true })) ? { ok: true } : { ok: false, error: "تعذر تفعيل الحساب، جرب تاني" };
}
