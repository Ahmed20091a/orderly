import { enforceClientLimit } from "@/lib/rate-limit";
import { originMatchesHost } from "@/lib/api-guard";

/** Full-origin check: scheme AND host (with port) must match the request; unparsable or missing is a refusal. */
export function sameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  let proto: string;
  try {
    proto = new URL(req.url).protocol;
  } catch {
    return false;
  }
  return originMatchesHost(req.headers.get("origin"), req.headers.get("host"), proto);
}

/** Shared limit kept in the database, so every server instance counts the same requests. */
export async function limited(_req: Request, scope: string, max: number, windowMs = 60_000): Promise<boolean> {
  const result = await enforceClientLimit(scope, max, windowMs);
  return !result.ok;
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  const text = await req.text();
  if (text.length > 6000) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
