/** True when the user turned motion off, in the site switch or in the OS. Safe to call on the client only. */
export function motionReduced(): boolean {
  if (typeof window === "undefined") return false;
  return document.documentElement.classList.contains("reduce-motion") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
