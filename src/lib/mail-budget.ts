import { enforceRateLimit } from "@/lib/rate-limit";
import { noticeMail } from "@/lib/email-templates";
import { sendMail } from "@/lib/mailer";

const DAY_MS = 24 * 60 * 60 * 1000;
const CAP = 300;

type Limiter = typeof enforceRateLimit;

/**
 * Free Brevo plan: 300 mails a day. Every mail the app sends counts once toward two shared counters
 * (230 and 270, 24h window; the hard budget is 285, see mail-gate.ts). The first send that finds a counter full tells the owner once per window.
 * Built on the existing rate limiter, so there is no new table or database function. Best effort:
 * it never throws and never blocks or fails the mail that was just sent.
 */
export async function trackMailSent(
  env: NodeJS.ProcessEnv = process.env,
  limiter: Limiter = enforceRateLimit,
  notify: typeof sendMail = sendMail,
): Promise<void> {
  try {
    const to = env.OWNER_NOTIFY_EMAIL;
    for (const level of [230, 270] as const) {
      const used = await limiter(`mail-sent-${level}`, "all", level, DAY_MS);
      if (used.ok || used.reason !== "limited") continue;
      const first = await limiter(`mail-alert-${level}`, "all", 1, DAY_MS);
      if (!first.ok || !to) continue;
      const mail = noticeMail(`تنبيه: بريد Orderly وصل ${level} من ${CAP} النهارده`, [
        ["الحد اليومي في Brevo المجاني", String(CAP)],
        ["اتبعت تقريبًا", `أكتر من ${level}`],
        ["اللي يحصل لو الحد خلص", "أكواد التسجيل واستعادة كلمة السر وكود الأدمن مش هتوصل لحد ما اليوم يعدي"],
      ]);
      await notify(to, mail.subject, mail.text, env, mail.html, true);
    }
  } catch {
    /* never affects the mail itself */
  }
}
