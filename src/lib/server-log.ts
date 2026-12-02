/**
 * Server-side operational logging, the only approved console path outside the
 * client-error route. Fixed scope string plus the error's message (truncated) —
 * never pass request bodies, tokens, secrets, or user data.
 */
export function logServerError(scope: string, e: unknown) {
  const raw = e instanceof Error ? e.message : String(e);
  // strip secret-looking material an exception message may carry before it reaches the log:
  // bearer tokens, key=value secrets, and long unbroken tokens (hashes, api keys, signed urls)
  const msg = raw
    .replace(/bearer\s+\S+/gi, "bearer [redacted]")
    .replace(/(api[-_]?key|token|secret|password|passwd|authorization|credential)s?["']?\s*[:=]\s*["']?\S+/gi, "$1=[redacted]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted]") // JWTs
    .replace(/[a-z0-9_+/-]{32,}={0,2}/gi, "[redacted]");
  console.error(`${scope}: ${msg.slice(0, 200)}`);
}
