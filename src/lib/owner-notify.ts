import { enforceRateLimit } from "@/lib/rate-limit";
import { noticeMail } from "@/lib/email-templates";
import { mailerConfigured, sendMail } from "@/lib/mailer";

const cairoTime = (d = new Date()) =>
  new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" }).format(d);

/**
 * Tells the owner a store signed up. Only the store name and the time are sent.
 * Two global caps keep a bot flood from spamming the inbox or using up the mail quota.
 */
export async function notifyOwnerSignup(storeName: string | null): Promise<void> {
  const to = process.env.OWNER_NOTIFY_EMAIL;
  if (!to || !mailerConfigured()) return;
  const hourly = await enforceRateLimit("signup-notify", "all", 10, 60 * 60 * 1000);
  if (!hourly.ok) return;
  const daily = await enforceRateLimit("signup-notify-day", "all", 40, 24 * 60 * 60 * 1000);
  if (!daily.ok) return;
  if (storeName === null) {
    const mail = noticeMail("حساب عميل جديد على Orderly", [["النوع", "حساب عميل"], ["الوقت", cairoTime()]]);
    await sendMail(to, mail.subject, mail.text, process.env, mail.html);
    return;
  }
  const name = storeName.replace(/[\r\n]+/g, " ").slice(0, 80);
  const mail = noticeMail("تسجيل جديد على Orderly", [["المتجر", name], ["الوقت", cairoTime()]]);
  await sendMail(to, mail.subject, mail.text, process.env, mail.html);
}

/** Tells the owner a merchant opened a help ticket. No message text or phone number is logged anywhere. */
export async function notifyOwnerHelpTicket(topic: string, message: string): Promise<void> {
  const to = process.env.OWNER_NOTIFY_EMAIL;
  if (!to || !mailerConfigured()) return;
  const hourly = await enforceRateLimit("help-notify", "all", 30, 60 * 60 * 1000);
  if (!hourly.ok) return;
  const daily = await enforceRateLimit("help-notify-day", "all", 60, 24 * 60 * 60 * 1000);
  if (!daily.ok) return;
  const mail = noticeMail("تذكرة دعم جديدة على Orderly", [
    ["الموضوع", topic.slice(0, 60)],
    ["الرسالة", message.replace(/[\r\n]+/g, " ").slice(0, 300)],
    ["الوقت", cairoTime()],
    ["المكان", "لوحة الإدارة ← تذاكر الدعم"],
  ]);
  await sendMail(to, mail.subject, mail.text, process.env, mail.html);
}

/** New message on an existing help ticket. Shares the help-notify hourly cap with new-ticket mail. */
export async function notifyOwnerHelpMessage(message: string): Promise<void> {
  const to = process.env.OWNER_NOTIFY_EMAIL;
  if (!to || !mailerConfigured()) return;
  const hourly = await enforceRateLimit("help-notify", "all", 30, 60 * 60 * 1000);
  if (!hourly.ok) return;
  const daily = await enforceRateLimit("help-notify-day", "all", 60, 24 * 60 * 60 * 1000);
  if (!daily.ok) return;
  const mail = noticeMail("رسالة جديدة في تذكرة دعم على Orderly", [
    ["الرسالة", message.replace(/[\r\n]+/g, " ").slice(0, 300)],
    ["الوقت", cairoTime()],
    ["المكان", "لوحة الإدارة ← تذاكر الدعم"],
  ]);
  await sendMail(to, mail.subject, mail.text, process.env, mail.html);
}

type Digest = {
  new_sellers: number; new_customers: number; orders: number; orders_value: number;
  payments_paid: number; payment_problems: number; total_sellers: number; total_orders: number;
  /** Emails counted in the last 24h for signup codes, reset codes and visitor notices (absent on an older DB). */
  mail_counted?: number;
};

/** Brevo free plan: 300 sends per day. Warn from 80%. */
export const MAIL_DAILY_CAP = 300;
const mailWarn = (d: Digest) => (d.mail_counted ?? 0) >= MAIL_DAILY_CAP * 0.8;

export function digestMail(d: Digest, totpEnrolled: boolean | null = null) {
  return noticeMail(
    "ملخص Orderly لآخر 24 ساعة",
    [
      ...(totpEnrolled === false
        ? [["المصادقة بخطوتين", "تطبيق المصادقة (TOTP) لسه مش مفعّل لحساب الإدارة — فعّله من لوحة الإدارة؛ مقترح إنه يبقى إلزامي ابتداءً من 16 ديسمبر 2026"] as [string, string]]
        : []),
      ...(mailWarn(d)
        ? [["تنبيه حد الإيميل", `الإيميلات المحسوبة (أكواد التسجيل والاسترجاع وتنبيه الزوار) ${d.mail_counted} من حد Brevo اليومي ${MAIL_DAILY_CAP}. لو قرب يخلص، التسجيل والاسترجاع هيفشلوا. فكّر في ترقية Brevo أو تقليل الإرسال.`] as [string, string]]
        : []),
      ["تسجيلات تجار جديدة", String(d.new_sellers)],
      ["حسابات عملاء جديدة", String(d.new_customers)],
      ["طلبات جديدة", `${d.orders} (${d.orders_value} جنيه)`],
      ["مدفوعات ناجحة", String(d.payments_paid)],
      ["مشاكل دفع", String(d.payment_problems)],
      ["الإجمالي", `${d.total_sellers} تاجر، ${d.total_orders} طلب`],
    ],
    "أخطاء التشغيل التفصيلية موجودة في Vercel، قسم Logs.",
  );
}

export function digestText(d: Digest): string {
  return [
    "ملخص Orderly لآخر 24 ساعة",
    ...(mailWarn(d) ? [`تنبيه حد الإيميل: ${d.mail_counted} من ${MAIL_DAILY_CAP} (حد Brevo اليومي)`] : []),
    `تسجيلات تجار جديدة: ${d.new_sellers}`,
    `حسابات عملاء جديدة: ${d.new_customers}`,
    `طلبات جديدة: ${d.orders} (بقيمة ${d.orders_value} جنيه)`,
    `مدفوعات ناجحة: ${d.payments_paid}`,
    `مشاكل دفع (فشل أو مبلغ غير مطابق): ${d.payment_problems}`,
    `الإجمالي: ${d.total_sellers} تاجر، ${d.total_orders} طلب`,
    "أخطاء التشغيل التفصيلية موجودة في Vercel، قسم Logs.",
  ].join("\n");
}

const EXCEPTION_LABEL: Record<string, string> = {
  already_paid: "دفع مكرر لطلب مدفوع (العميل اتحاسب مرتين)",
  amount_mismatch: "مبلغ مدفوع مختلف عن إجمالي الطلب (الفلوس معلقة والطلب غير مدفوع)",
  order_closed: "دفع وصل لطلب مرفوض أو ملغي",
  order_mismatch: "الدفع بيشير لطلب Paymob مختلف عن اللي اتسجل قبل كده",
};

/** Tells the owner a payment needs reconciliation. Only the kind and the amount are sent: no names, phones or order contents.
 * Returns true only when the email actually went out; callers record the attempt in the payment-exception outbox. */
export async function notifyOwnerPaymentException(kind: string, amountCents: number): Promise<boolean> {
  const to = process.env.OWNER_NOTIFY_EMAIL;
  if (!to || !mailerConfigured()) return false;
  const hourly = await enforceRateLimit("payment-exception-notify", "all", 30, 60 * 60 * 1000);
  if (!hourly.ok) return false;
  const daily = await enforceRateLimit("payment-exception-notify-day", "all", 60, 24 * 60 * 60 * 1000);
  if (!daily.ok) return false;
  const mail = noticeMail("دفع محتاج مراجعة على Orderly", [
    ["الحالة", EXCEPTION_LABEL[kind] ?? kind],
    ["المبلغ (جنيه)", (amountCents / 100).toFixed(2)],
    ["الوقت", cairoTime()],
    ["المكان", "لوحة الإدارة ← مراجعة المدفوعات"],
  ]);
  return sendMail(to, mail.subject, mail.text, process.env, mail.html);
}

/** One-time alert that a payment-exception notification exhausted every retry (dead letter). The dashboard stays the authoritative record; this mail exists so a dead letter is never silent. */
export async function notifyOwnerPaymentExceptionDeadLetter(kind: string, amountCents: number, attempts: number): Promise<boolean> {
  const to = process.env.OWNER_NOTIFY_EMAIL;
  if (!to || !mailerConfigured()) return false;
  const hourly = await enforceRateLimit("payment-exception-deadletter", "all", 30, 60 * 60 * 1000);
  if (!hourly.ok) return false;
  const daily = await enforceRateLimit("payment-exception-deadletter-day", "all", 60, 24 * 60 * 60 * 1000);
  if (!daily.ok) return false;
  const mail = noticeMail("تنبيه دفع لم يصل بعد كل المحاولات على Orderly", [
    ["الحالة", EXCEPTION_LABEL[kind] ?? kind],
    ["المبلغ (جنيه)", (amountCents / 100).toFixed(2)],
    ["المحاولات", String(attempts)],
    ["الوقت", cairoTime()],
    ["المكان", "لوحة الإدارة ← مراجعة المدفوعات"],
  ]);
  return sendMail(to, mail.subject, mail.text, process.env, mail.html);
}
