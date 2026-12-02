import { enforceRateLimit } from "@/lib/rate-limit";

/**
 * One shared daily mail budget, reserved BEFORE a mail is sent (Brevo free plan: 300 a day).
 *
 *   MAIL_DAY_HARD    285  every mail the app sends, all kinds together (15 left for counting slack).
 *   MAIL_NOTICE_DAY  190  notices only (owner alerts, visitor notice, digest, "account exists" note).
 *
 * Sign-in codes (signup, password reset, admin) only draw from the hard budget, so even when notices
 * use all 190 their share, at least 95 mails a day stay reserved for codes. Both counters use
 * consume_rate_limit, which is one atomic INSERT .. ON CONFLICT DO UPDATE in Postgres: concurrent
 * requests on any number of instances cannot reserve more than the limit. The reservation is made
 * before sending, so a failed send still spends its slot. That errs on the safe side.
 * When the database cannot answer, nothing is sent (fail closed).
 */
export const MAIL_DAY_HARD = 285;
export const MAIL_NOTICE_DAY = 190;
export type MailKind = "code" | "notice";
type Limiter = typeof enforceRateLimit;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function reserveMail(kind: MailKind, limiter: Limiter = enforceRateLimit): Promise<boolean> {
  try {
    if (kind === "notice") {
      const notice = await limiter("mail-day-notice", "all", MAIL_NOTICE_DAY, DAY_MS);
      if (!notice.ok) return false;
    }
    const all = await limiter("mail-day-all", "all", MAIL_DAY_HARD, DAY_MS);
    return all.ok;
  } catch {
    return false;
  }
}
