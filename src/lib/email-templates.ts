/** Mail layout that follows the site: dark panel, green accent, Arabic right to left, wordmark on top. */
import { DEFAULT_SITE_URL } from "@/lib/mail-defaults";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).replace(/\/$/, "");
const FONT = "Cairo, Tahoma, 'Segoe UI', Arial, sans-serif";

type LayoutOptions = { preheader?: string; plain?: boolean };

/**
 * `plain` is used for verification-code mails: no remote image and no link, so the mail carries no vercel.app URL
 * (a heavily abused shared domain that URL filters distrust). The wordmark becomes styled text.
 */
function layout(title: string, inner: string, foot: string, options: LayoutOptions = {}) {
  const preheader = options.preheader ?? title;
  const plain = options.plain ?? false;
  const brand = plain
    ? `<span style="display:block;font-size:26px;line-height:40px;font-weight:800;color:#f3f7f6;">Orderly</span>`
    : `<a href="${SITE}" style="text-decoration:none;color:#f3f7f6;"><img src="${SITE}/email-logo.png" width="132" height="40" alt="Orderly" style="display:block;border:0;outline:none;height:40px;width:132px;font-size:26px;font-weight:800;color:#f3f7f6;"></a>`;
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light"><title>${esc(title)}</title></head>
<body bgcolor="#0a1215" style="margin:0;padding:0;background:#0a1215;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#0a1215;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0a1215" style="background:#0a1215;"><tr><td align="center" bgcolor="#0a1215" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;">
<tr><td align="left" dir="ltr" style="padding:0 4px 20px 4px;font-family:system-ui,-apple-system,'Segoe UI',Arial,sans-serif;">
${brand}
</td></tr>
<tr><td bgcolor="#111c22" style="background:#111c22;border:1px solid #1d2d35;border-radius:16px;padding:28px 24px;font-family:${FONT};color:#e6efed;text-align:right;">
${inner}
</td></tr>
<tr><td style="padding:16px 8px 0 8px;font-family:${FONT};font-size:12px;line-height:1.8;color:#7f9792;text-align:right;">${foot}</td></tr>
</table></td></tr></table></body></html>`;
}

const heading = (t: string) => `<h1 style="margin:0 0 8px 0;font-size:20px;line-height:1.5;font-weight:800;color:#f3f7f6;">${esc(t)}</h1>`;
const para = (t: string) => `<p style="margin:0 0 16px 0;font-size:14px;line-height:1.9;color:#b7c8c4;">${esc(t)}</p>`;

export type MailParts = { subject: string; text: string; html: string };

export function codeMail(code: string, purpose: "signup" | "admin" | "reset"): MailParts {
  const isAdmin = purpose === "admin";
  const isReset = purpose === "reset";
  // The code comes first everywhere (subject, hidden preview line, first line of the text), so the
  // inbox list and phone notification show it without opening the mail.
  const what = isAdmin ? "كود الدخول لإدارة Orderly" : isReset ? "كود استرجاع كلمة السر في Orderly" : "كود تفعيل حسابك في Orderly";
  const subject = `${code} هو ${what}`;
  const lead = isAdmin
    ? "اكتب الكود ده في صفحة الدخول للإدارة."
    : isReset
      ? "اكتب الكود ده في نفس الصفحة اللي طلبت منها استرجاع كلمة السر، وبعدها اختار كلمة سر جديدة."
      : "اكتب الكود ده في نفس الصفحة اللي سجّلت منها عشان تفعّل حسابك.";
  const digits = esc(code);
  const inner = `${heading(isAdmin ? "كود الدخول للإدارة" : isReset ? "كود استرجاع كلمة السر" : "كود تفعيل الحساب")}${para(lead)}
<div dir="ltr" style="margin:20px 0;padding:18px 12px;background:#0a1215;border:1px solid #13bd85;border-radius:12px;text-align:center;font-family:'Courier New',Consolas,monospace;font-size:34px;font-weight:700;letter-spacing:10px;color:#13bd85;">${digits}</div>
<p style="margin:0;font-size:13px;line-height:1.9;color:#b7c8c4;">الكود صالح 10 دقايق ويتستخدم مرة واحدة.</p>`;
  const foot = isAdmin
    ? "لو مش انت اللي طلبت الكود، تجاهل الرسالة وغيّر كلمة السر."
    : isReset
      ? "لو مش انت اللي طلبت الكود، تجاهل الرسالة. كلمة السر مش هتتغير من غير الكود."
      : "لو مش انت اللي سجّلت، تجاهل الرسالة وماحدش هيقدر يدخل بالحساب.";
  const text = `${subject}\n\n${lead}\n\nالكود: ${code}\n\nالكود صالح 10 دقايق ويتستخدم مرة واحدة.\n${foot}`;
  return { subject, text, html: layout(subject, inner, esc(foot), { preheader: `${subject}. صالح 10 دقايق.`, plain: true }) };
}

export function noticeMail(subject: string, lines: [string, string][], note?: string): MailParts {
  const rows = lines
    .map(([k, v]) => `<tr><td style="padding:8px 0;border-bottom:1px solid #1d2d35;font-size:13px;color:#7f9792;">${esc(k)}</td><td style="padding:8px 0;border-bottom:1px solid #1d2d35;font-size:14px;font-weight:700;color:#f3f7f6;text-align:left;">${esc(v)}</td></tr>`)
    .join("");
  const inner = `${heading(subject)}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;">${rows}</table>`;
  const text = `${subject}\n\n${lines.map(([k, v]) => `${k}: ${v}`).join("\n")}${note ? `\n\n${note}` : ""}`;
  return { subject, text, html: layout(subject, inner, esc(note ?? "رسالة تلقائية من Orderly.")) };
}
