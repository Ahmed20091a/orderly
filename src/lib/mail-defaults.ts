/**
 * The one place the mail domain and the site URL are defined. Both were written out by hand in the
 * mailer and in the templates, so a change had to be made twice and could drift.
 */
export const DEFAULT_MAIL_DOMAIN = "orderly-eg.vercel.app";
export const DEFAULT_SITE_URL = `https://${DEFAULT_MAIL_DOMAIN}`;

/**
 * Mailbox providers we do not control. A Message-ID there would claim a domain that is not ours, and Gmail
 * treats a gmail.com Message-ID from a non-Gmail sender as a forgery signal, so those fall back to the site domain.
 */
export const PUBLIC_MAILBOX_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "hotmail.com", "outlook.com", "live.com", "msn.com",
  "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "mail.com", "zoho.com",
  "yandex.com", "mail.ru",
]);
