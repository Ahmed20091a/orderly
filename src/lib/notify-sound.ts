"use client";

/**
 * Chat message sound, generated with WebAudio (no external files or hosts, CSP-safe).
 * Autoplay rules: the AudioContext is only created/resumed after a user gesture
 * (unlockSound on pointerdown/click); sounds requested before any gesture are skipped.
 * The mute toggle persists in localStorage and notifies listeners so headers re-render.
 */

const MUTE_KEY = "orderly.soundMuted";
const CHANGE_EVENT = "orderly-sound-changed";

let ctx: AudioContext | null = null;
let unlockArmed = false;

function makeContext(): AudioContext | null {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx ??= new AC();
    return ctx;
  } catch {
    return null;
  }
}

/** Keep re-trying the resume on every real gesture until the context actually runs.
 *  iOS suspends audio when the tab/app is hidden, so a single once-only tap is not enough. */
function armUnlock(): void {
  if (unlockArmed || typeof window === "undefined") return;
  unlockArmed = true;
  const events = ["pointerdown", "touchstart", "click", "keydown"] as const;
  const handler = () => {
    unlockSound();
    if (ctx?.state === "running") {
      events.forEach((e) => window.removeEventListener(e, handler));
    }
  };
  events.forEach((e) => window.addEventListener(e, handler, { passive: true }));
  // Coming back from the background (app switch, lock screen) leaves iOS audio suspended.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") unlockSound();
  });
  window.addEventListener("pageshow", () => unlockSound());
}

export function isSoundMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    /* storage unavailable: the toggle stays visual-only */
  }
}

export function onSoundPreferenceChange(listener: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
}

/** Call from a user-gesture handler (click / pointerdown) so later sounds are allowed to play. */
export function unlockSound(): void {
  armUnlock();
  const c = makeContext();
  if (!c) return;
  try {
    // "suspended" (autoplay lock / first visit) and "interrupted" (iOS phone call, Siri) both need a resume.
    if (c.state !== "running") void c.resume().catch(() => {});
  } catch {
    /* audio unavailable */
  }
}

/** Soft single bell (G4 ~392 Hz, faint octave harmonic, fast attack, smooth decay). No-op while muted or locked.
 *  The customer widget passes force=true: its sound is always on (it has no mute toggle). */
export function playMessageSound(force = false): void {
  if (!force && isSoundMuted()) return;
  armUnlock();
  const c = makeContext();
  if (!c) return;
  const start = () => {
    if (!ctx || ctx.state !== "running") return;
    ring(ctx);
  };
  if (c.state === "running") {
    start();
  } else {
    // If the context is suspended/interrupted (e.g. back from another app), try to wake it and
    // play right after. Outside a gesture this may stay suspended on iOS; the next tap re-arms it.
    void c.resume().then(start).catch(() => {});
  }
}

function ring(c: AudioContext): void {
  try {
    const now = c.currentTime;
    const partial = (freq: number, peak: number, decayEnd: number) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + decayEnd);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + 1);
    };
    partial(392, 0.16, 0.6); // fundamental G4, mostly faded by ~0.4s, silent by ~0.6s
    partial(784, 0.04, 0.35); // faint octave for the bell feel
  } catch {
    /* never break chat over a sound */
  }
}

// Arm the gesture listeners as soon as the module loads so the very first tap counts.
armUnlock();
