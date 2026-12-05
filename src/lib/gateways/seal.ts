import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { GatewayId } from "./catalog";

/** GCM authentication tag length in bytes. Pinned so a truncated tag can never be accepted. */
export const AUTH_TAG_LENGTH = 16;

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
    // Pin the tag length: without authTagLength Node accepts a tag as short as 4 bytes, so a
    // truncated tag would be verified against fewer bits than the cipher intends. This length
    // guard sits behind the 29-byte floor above and therefore cannot fire on its own; it is
    // defence in depth, the real protection is the explicit authTagLength below.
    const tag = raw.subarray(12, 12 + AUTH_TAG_LENGTH);
    if (tag.length !== AUTH_TAG_LENGTH) return null;
    const decipher = createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12), { authTagLength: AUTH_TAG_LENGTH });
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(tag);
    const text = Buffer.concat([decipher.update(raw.subarray(12 + AUTH_TAG_LENGTH)), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : null;
  } catch {
    return null;
  }
}
