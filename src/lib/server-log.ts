/**
 * Server-side operational logging, the only approved console path outside the
 * client-error route. Fixed scope string plus the error's message (truncated) —
 * never pass request bodies, tokens, secrets, or user data.
 */
export function logServerError(scope: string, e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  console.error(`${scope}: ${msg.slice(0, 200)}`);
}
