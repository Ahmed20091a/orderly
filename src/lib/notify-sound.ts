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
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx ??= new AC();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    /* audio unavailable */
  }
}

/** Soft single bell (G4 ~392 Hz, faint octave harmonic, fast attack, smooth decay). No-op while muted or locked. */
export function playMessageSound(): void {
  if (isSoundMuted() || !ctx || ctx.state !== "running") return;
  try {
    const now = ctx.currentTime;
    const partial = (freq: number, peak: number, decayEnd: number) => {
      const osc = ctx!.createOscillator();
      const gain = ctx!.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + decayEnd);
      osc.connect(gain);
      gain.connect(ctx!.destination);
      osc.start(now);
      osc.stop(now + 1);
    };
    partial(392, 0.16, 0.6); // fundamental G4, mostly faded by ~0.4s, silent by ~0.6s
    partial(784, 0.04, 0.35); // faint octave for the bell feel
  } catch {
    /* never break chat over a sound */
  }
}
