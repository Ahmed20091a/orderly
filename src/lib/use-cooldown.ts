"use client";

import { useCallback, useEffect, useState } from "react";

/** Counts seconds down so a form can disable its button. Reads "after N seconds" from rate-limit messages. */
export function useCooldown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const id = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(id);
  }, [left]);
  const start = useCallback((seconds: number) => setLeft(seconds), []);
  const fromError = useCallback((message: string) => {
    const m = message.match(/(?:بعد|استنى) (\d+) ثواني|بعد (\d+) ثانية/);
    const seconds = m ? Number(m[1] ?? m[2]) : 0;
    if (seconds > 0 && seconds <= 60) setLeft(seconds);
  }, []);
  return { left, start, fromError };
}
