import { createHmac, timingSafeEqual } from "node:crypto";
import type { GoogleMode, GoogleType } from "@/lib/google-decision";

export const INTENT_COOKIE = "orderly_g";
export const INTENT_MAX_AGE = 10 * 60;

type Intent = { type: GoogleType; mode: GoogleMode; exp: number; n: string };

const key = () => process.env.ADMIN_CODE_PEPPER ?? "";
const mac = (body: string) => createHmac("sha256", key()).update(`google-intent:${body}`).digest("base64url");

export function signIntent(type: GoogleType, mode: GoogleMode, nonce: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ type, mode, exp: now + INTENT_MAX_AGE * 1000, n: nonce } satisfies Intent)).toString("base64url");
  return `${body}.${mac(body)}`;
}

export function readIntent(value: string | undefined, now = Date.now()): { type: GoogleType; mode: GoogleMode; n: string } | null {
  if (!value || key().length < 32) return null;
  const parts = value.split(".");
  if (parts.length !== 2) return null;
  const [body, tag] = parts;
  if (!body || !tag) return null;
  const want = Buffer.from(mac(body));
  const got = Buffer.from(tag);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<Intent>;
    if ((v.type !== "seller" && v.type !== "customer") || (v.mode !== "login" && v.mode !== "register")) return null;
    if (typeof v.exp !== "number" || v.exp < now) return null;
    if (typeof v.n !== "string" || v.n.length < 16) return null;
    return { type: v.type, mode: v.mode, n: v.n };
  } catch {
    return null;
  }
}
