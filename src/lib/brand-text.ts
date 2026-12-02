/** Same stripping as the visitor name: no angle brackets, no control characters; the name stays on one line. */
export function cleanBrand(value: unknown, max: number, oneLine: boolean): string {
  const controls = oneLine ? /[\u0000-\u001f\u007f]+/g : /[\u0000-\u0009\u000b-\u001f\u007f]+/g;
  return String(value ?? "").replace(/[<>]/g, "").replace(controls, " ").trim().slice(0, max);
}
