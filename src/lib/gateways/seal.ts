import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { GatewayId } from "./catalog";

function key(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const raw = env.GATEWAY_SEAL_KEY;
  if (!raw || raw.length < 32) return null;
  return createHash("sha256").update(raw).digest();
}

export const sealingAvailable = (env: NodeJS.ProcessEnv = process.env) => key(env) !== null;

export function seal(id: GatewayId | string, secrets: Record<string, string>, env: NodeJS.ProcessEnv = process.env): string | null {
  const k = key(env);
  if (!k) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  cipher.setAAD(Buffer.from(id));
  const body = Buffer.concat([cipher.update(JSON.stringify(secrets), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

export function unseal(id: GatewayId | string, blob: string, env: NodeJS.ProcessEnv = process.env): Record<string, string> | null {
  const k = key(env);
  if (!k || typeof blob !== "string" || blob.length > 4000) return null;
  try {
    const raw = Buffer.from(blob, "base64url");
    if (raw.length < 29) return null;
    const decipher = createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(raw.subarray(12, 28));
    const text = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : null;
  } catch {
    return null;
  }
}
