export type ClientErrorReport = { name: string; message: string; digest: string; path: string };

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "";

/** Keeps only short plain text. The page path loses its query string and any token-like segment. */
export function sanitizeClientError(input: Record<string, unknown> | null): ClientErrorReport | null {
  if (!input) return null;
  const message = clean(input.message, 300);
  if (!message) return null;
  const rawPath = clean(input.path, 200).split(/[?#]/)[0];
  const path = rawPath
    .split("/")
    .map((s) => (/^[0-9a-f-]{20,}$/i.test(s) ? ":id" : s))
    .join("/");
  return { name: clean(input.name, 60), message, digest: clean(input.digest, 40), path };
}
