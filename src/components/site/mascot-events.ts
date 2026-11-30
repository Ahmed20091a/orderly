export type BotSignal = { kind: "move" | "focus" | "type" | "submit" | "blur"; x?: number; y?: number };

/** Pointer, focus, typing and submit events from the page, for the robot to react to. */
export function watchPage(onSignal: (s: BotSignal) => void): () => void {
  const isField = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
  const move = (e: PointerEvent) => onSignal({ kind: "move", x: e.clientX, y: e.clientY });
  const focus = (e: FocusEvent) => {
    if (!isField(e.target)) return;
    const r = (e.target as HTMLElement).getBoundingClientRect();
    onSignal({ kind: "focus", x: r.left + r.width / 2, y: r.top + r.height / 2 });
  };
  const blur = (e: FocusEvent) => {
    if (isField(e.target)) onSignal({ kind: "blur" });
  };
  const type = (e: Event) => {
    if (isField(e.target)) onSignal({ kind: "type" });
  };
  const submit = () => onSignal({ kind: "submit" });
  document.addEventListener("pointermove", move, { passive: true });
  document.addEventListener("focusin", focus);
  document.addEventListener("focusout", blur);
  document.addEventListener("input", type);
  document.addEventListener("submit", submit, true);
  return () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("focusin", focus);
    document.removeEventListener("focusout", blur);
    document.removeEventListener("input", type);
    document.removeEventListener("submit", submit, true);
  };
}
