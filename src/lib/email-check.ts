/** Mistyped provider domains and the address the person most likely meant. */
const TYPO_DOMAINS: Record<string, string> = {
  "gmial.com": "gmail.com", "gmal.com": "gmail.com", "gamil.com": "gmail.com", "gmaill.com": "gmail.com", "gmai.com": "gmail.com",
  "gmail.co": "gmail.com", "gmail.cm": "gmail.com", "gmail.con": "gmail.com", "gmail.om": "gmail.com", "gmail.vom": "gmail.com",
  "gmail.cim": "gmail.com", "gmil.com": "gmail.com", "gnail.com": "gmail.com", "gmeil.com": "gmail.com", "gemail.com": "gmail.com",
  "gmaol.com": "gmail.com", "gmailcom.com": "gmail.com", "gmali.com": "gmail.com", "gimail.com": "gmail.com", "ggmail.com": "gmail.com",
  "hotmial.com": "hotmail.com", "hotmal.com": "hotmail.com", "hotnail.com": "hotmail.com", "hotmai.com": "hotmail.com", "homail.com": "hotmail.com",
  "hotmail.co": "hotmail.com", "hotmail.con": "hotmail.com", "hotmail.cm": "hotmail.com", "hotmil.com": "hotmail.com", "hotmaill.com": "hotmail.com",
  "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com", "yahho.com": "yahoo.com", "yhoo.com": "yahoo.com", "yaoo.com": "yahoo.com",
  "yahoo.con": "yahoo.com", "yahoo.co": "yahoo.com", "yahoo.cm": "yahoo.com", "yahou.com": "yahoo.com",
  "outlok.com": "outlook.com", "outloook.com": "outlook.com", "outlook.con": "outlook.com", "outluk.com": "outlook.com", "outlook.co": "outlook.com", "otlook.com": "outlook.com",
  "iclod.com": "icloud.com", "icoud.com": "icloud.com", "icloud.con": "icloud.com", "iclould.com": "icloud.com",
};

/** Providers whose mail always works, so no DNS lookup is needed for them. */
export const KNOWN_MAIL_DOMAINS = new Set(["gmail.com", "googlemail.com", "hotmail.com", "outlook.com", "live.com", "yahoo.com", "icloud.com", "me.com", "proton.me", "protonmail.com"]);

const LOCAL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const LABEL = /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/;

/** Returns an Arabic message when the address is malformed or uses a known mistyped domain; null when it looks fine. */
export function emailProblem(raw: string): string | null {
  const value = raw.trim();
  const parts = value.split("@");
  if (parts.length === 1 || (parts.length === 2 && (!parts[0] || !parts[1] || !parts[1].includes(".")))) return "اكتب الإيميل كامل مع اسم الموقع، زي name@gmail.com";
  if (parts.length !== 2) return "بريد إلكتروني غير صالح";
  const [local, domain] = [parts[0], parts[1].toLowerCase()];
  if (!local || local.length > 64 || !LOCAL.test(local) || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return "بريد إلكتروني غير صالح";
  const labels = domain.split(".");
  if (labels.length < 2 || labels.some((l) => !LABEL.test(l)) || !/^[a-z]{2,}$/.test(labels[labels.length - 1])) return "بريد إلكتروني غير صالح";
  const fix = TYPO_DOMAINS[domain];
  if (fix) return `البريد ده شكله فيه غلطة. تقصد ${local}@${fix}؟`;
  return null;
}

/** A bare username with no @ gets the default domain; anything that already has an @ is left alone. */
export function completeEmail(raw: string): string {
  const value = raw.trim();
  const missing = value.match(/^([A-Za-z0-9._+-]*[A-Za-z0-9_+-])\.?(gmail\.com|hotmail\.com|yahoo\.com|outlook\.com|icloud\.com)$/i);
  if (missing && !value.includes("@")) return `${missing[1]}@${missing[2].toLowerCase()}`;
  if (value && !value.includes("@") && /^[A-Za-z0-9._+-]+$/.test(value)) return `${value}@gmail.com`;
  return value;
}
