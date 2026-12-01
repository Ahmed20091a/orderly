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

/** Short two-tone notice for an incoming chat message. No-op while muted or locked. */
export function playMessageSound(): void {
  if (isSoundMuted() || !ctx || ctx.state !== "running") return;
  try {
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    gain.connect(ctx.destination);
    const tone = (freq: number, start: number, length: number) => {
      const osc = ctx!.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + start);
      osc.connect(gain);
      osc.start(now + start);
      osc.stop(now + start + length);
    };
    tone(880, 0, 0.12);
    tone(660, 0.12, 0.18);
  } catch {
    /* never break chat over a sound */
  }
}
