import { promises as dns } from "node:dns";
import { KNOWN_MAIL_DOMAINS } from "@/lib/email-check";

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    work.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

/** False only when DNS says the domain does not exist or has no way to receive mail. Lookup trouble never blocks a signup. */
export async function domainReceivesMail(email: string): Promise<boolean> {
  const domain = email.trim().toLowerCase().split("@")[1];
  if (!domain) return false;
  if (KNOWN_MAIL_DOMAINS.has(domain)) return true;
  try {
    const mx = await withTimeout(dns.resolveMx(domain), 2500);
    if (mx.some((r) => r.exchange && r.exchange !== ".")) return true;
    return false;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "ENODATA") {
      try {
        const a = await withTimeout(dns.resolve4(domain), 2000);
        return a.length > 0;
      } catch (inner) {
        const c = (inner as { code?: string }).code;
        return !(c === "ENOTFOUND" || c === "ENODATA");
      }
    }
    return code !== "ENOTFOUND";
  }
}
