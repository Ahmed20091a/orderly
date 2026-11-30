import { createHmac, randomInt } from "node:crypto";

export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

/** Keyed hash bound to the account and the login session, so a code only works for the session it was sent to. */
export function hashCode(code: string, userId: string, sessionId: string, pepper: string): string {
  return createHmac("sha256", pepper).update(`${userId}:${sessionId}:${code}`).digest("hex");
}

export function sessionIdFromToken(accessToken: string | undefined): string | null {
  if (!accessToken) return null;
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { session_id?: unknown };
    return typeof payload.session_id === "string" && /^[0-9a-f-]{36}$/.test(payload.session_id) ? payload.session_id : null;
  } catch {
    return null;
  }
}

export const pepperAvailable = (env: NodeJS.ProcessEnv = process.env) => (env.ADMIN_CODE_PEPPER ?? "").length >= 32;
