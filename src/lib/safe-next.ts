/** A return path is only honoured when it points at a public store page or the store list. */
export function safeNext(search: string): string | null {
  const value = new URLSearchParams(search).get("next");
  if (!value) return null;
  return /^\/(s\/[a-z0-9-]{3,40}|stores)$/.test(value) ? value : null;
}
