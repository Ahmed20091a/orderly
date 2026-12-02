/**
 * New-visitor email for the owner. One email per new browser (a first-party cookie marks it), never per page view.
 * Holds no IP address and no user agent string: only the time, the landing path, the referrer host, a coarse device
 * type and the country the platform reports. Off switch: set VISITOR_NOTIFY=off (or remove SMTP_PASS) and redeploy.
 */
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|monitor|uptime|curl|wget|python|node-fetch|go-http|axios|java\/|okhttp|facebookexternalhit|whatsapp|telegram|vercel|checkly|pingdom/i;

export const VISITOR_COOKIE = "orderly_v";
export const VISITOR_SUBJECT = "Orderly: زائر جديد";
export const DAILY_CAP = 30;

export function isBot(ua: string | null): boolean {
  return !ua || ua.length < 20 || BOT.test(ua);
}

export function deviceType(ua: string): "موبايل" | "كمبيوتر" {
  return /mobile|android|iphone|ipad/i.test(ua) ? "موبايل" : "كمبيوتر";
}

/** Only a clean same-site path is accepted; anything else is dropped. */
export function cleanPath(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 120 || !v.startsWith("/") || v.startsWith("//")) return null;
  const p = v.split(/[?#]/)[0];
  if (/[\u0000-\u001f\u007f<>"'\\]/.test(p)) return null;
  return p;
}

/** Hostname only (no path, no query). Own site and unparsable values count as direct. */
export function referrerHost(v: unknown, ownHost: string | null): string {
  if (typeof v !== "string" || !v) return "مباشر";
  try {
    const h = new URL(v).hostname.slice(0, 80);
    return !h || h === ownHost?.split(":")[0] ? "مباشر" : h;
  } catch {
    return "مباشر";
  }
}

export function skipPath(path: string): boolean {
  return /^\/(admin|dashboard|api|_next)(\/|$)/.test(path);
}

export function buildVisitorMail(input: { path: string; referrer: string; device: string; country: string | null; at: Date }) {
  const when = new Intl.DateTimeFormat("ar-EG", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" }).format(input.at);
  const country = input.country && /^[A-Z]{2}$/.test(input.country) ? input.country : "غير معروف";
  const text = [
    "زائر جديد دخل موقع Orderly.",
    `الوقت: ${when} (توقيت القاهرة)`,
    `الصفحة: ${input.path}`,
    `جاي من: ${input.referrer}`,
    `الجهاز: ${input.device}`,
    `الدولة: ${country}`,
    "",
    `الحد الأقصى للإيميلات: ${DAILY_CAP} في اليوم`,
    "لإيقاف الإشعارات: VISITOR_NOTIFY=off ثم نشر جديد.",
  ].join("\n");
  return { subject: VISITOR_SUBJECT, text };
}
