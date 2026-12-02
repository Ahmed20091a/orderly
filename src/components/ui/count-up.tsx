"use client";

import { useEffect, useRef, useState } from "react";
import { motionReduced } from "@/lib/motion-pref";
import { validateCountUpParams, calculateCountUpValue } from "@/lib/count-up-math";

export interface CountUpProps {
  value: number;
  format: (n: number) => string;
  duration?: number;
}

/** Render the final value on the server. Animate once on mount and smoothly continue when the target changes. */
export function CountUp({ value, format, duration = 900 }: CountUpProps) {
  const { safeValue, safeDuration } = validateCountUpParams(value, duration);
  const [shown, setShown] = useState(safeValue);
  const [popped, setPopped] = useState(false);
  const shownRef = useRef(safeValue);
  const first = useRef(true);

  useEffect(() => {
    let raf = 0;
    let stopped = false;
    const show = (n: number) => { shownRef.current = n; setShown(n); };
    const startValue = first.current ? 0 : shownRef.current;
    first.current = false;
    setPopped(false);
    const finish = () => { stopped = true; cancelAnimationFrame(raf); show(safeValue); };
    if (motionReduced() || safeValue <= 0 || startValue === safeValue) {
      show(safeValue);
      return;
    }
    show(startValue);
    const start = performance.now();
    const tick = (now: number) => {
      if (stopped) return;
      if (motionReduced()) { finish(); return; }
      const progress = (now - start) / safeDuration;
      show(calculateCountUpValue(startValue, safeValue, progress, Number.isInteger(safeValue)));
      if (progress < 1) raf = requestAnimationFrame(tick);
      else { show(safeValue); setPopped(true); }
    };
    raf = requestAnimationFrame(tick);
    return () => { stopped = true; cancelAnimationFrame(raf); };
  }, [safeValue, safeDuration]);

  return (
    <span className={popped ? "value-pop" : undefined} onAnimationEnd={() => setPopped(false)}>
      <span className="sr-only">{format(safeValue)}</span>
      <span aria-hidden="true">{format(shown)}</span>
    </span>
  );
}
