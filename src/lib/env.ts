import { randomBytes } from "node:crypto";
import { resolveMode } from "./mode";

/**
 * RATE_LIMIT_SALT policy. The salt keys the HMAC that hides IPs and emails in the
 * rate_limits table. A guessable salt turns that table back into a lookup table, so:
 *  - production refuses to run (startup AND every hash) without a strong salt;
 *  - there is no built-in default value anywhere;
 *  - outside production a missing salt gets a random per-process value (never a
 *    fixed one), so development and tests cannot depend on a known salt.
 */
export const MIN_SALT_LENGTH = 32;
const MIN_DISTINCT_CHARS = 10;
const KNOWN_WEAK = [
  "changeme", "change-me", "change_me", "secret", "password", "passw0rd", "example", "sample",
  "placeholder", "default", "your-", "your_", "yoursalt", "salt", "test", "demo", "orderly",
  "123456", "abcdef", "qwerty", "xxxxxxxx", "00000000", "todo", "replace", "generate",
];

export function saltProblem(salt: string | undefined | null): string | null {
  if (!salt || salt.trim() === "") return "RATE_LIMIT_SALT is missing";
  if (salt !== salt.trim()) return "RATE_LIMIT_SALT has leading or trailing whitespace";
  if (salt.length < MIN_SALT_LENGTH) return `RATE_LIMIT_SALT must be at least ${MIN_SALT_LENGTH} characters`;
  if (new Set(salt).size < MIN_DISTINCT_CHARS) return "RATE_LIMIT_SALT has too little variety";
  const lower = salt.toLowerCase();
  if (KNOWN_WEAK.some((word) => lower.includes(word))) return "RATE_LIMIT_SALT looks like a placeholder or common word";
  if (/^(.{1,4})\1+$/.test(salt)) return "RATE_LIMIT_SALT is a repeated pattern";
  return null;
}

let devSalt: string | null = null;

/** Returns the salt to use, or throws in production when it is missing or weak. */
export function resolveRateLimitSalt(
  env: { RATE_LIMIT_SALT?: string; NODE_ENV?: string } = process.env as { RATE_LIMIT_SALT?: string; NODE_ENV?: string },
): string {
  const problem = saltProblem(env.RATE_LIMIT_SALT);
  if (!problem) return env.RATE_LIMIT_SALT as string;
  if (env.NODE_ENV === "production") throw new Error(`${problem}. Generate one with: openssl rand -hex 32`);
  if (env.RATE_LIMIT_SALT && env.RATE_LIMIT_SALT.trim() !== "") {
    // a weak value was set explicitly: do not silently use it even in development
    throw new Error(`${problem}. Generate one with: openssl rand -hex 32`);
  }
  devSalt ??= randomBytes(32).toString("hex");
  return devSalt;
}

/** Startup check (src/instrumentation.ts). Includes the server-only service key in the mode check. */
export function assertProductionEnv(env: Record<string, string | undefined> = process.env): void {
  if (env.NODE_ENV !== "production") return;
  const result = resolveMode(env);
  if (!result.ok) throw new Error(`Refusing to start: ${result.problem}`);
  if (result.mode === "demo") return; // explicit demo: no database, so no salt or service key
  const problem = saltProblem(env.RATE_LIMIT_SALT);
  if (problem) throw new Error(`Refusing to start: ${problem}. Generate one with: openssl rand -hex 32`);
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Refusing to start: SUPABASE_SERVICE_ROLE_KEY is missing");
}
