const PLUS_ONLY = new Set(["outlook.com", "hotmail.com", "live.com", "icloud.com", "me.com", "proton.me", "protonmail.com"]);

/** Comparison key for "same mailbox". Mirrors public.canonical_email in the database. */
export function canonicalEmail(input: string): string {
  const e = input.trim().toLowerCase();
  const at = e.indexOf("@");
  if (at < 0) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.split("+")[0].replace(/\./g, "");
  else if (PLUS_ONLY.has(domain)) local = local.split("+")[0];
  return `${local}@${domain}`;
}
