"use client";

import { useEffect, useRef, useState } from "react";
import { motionReduced } from "@/lib/motion-pref";

/** Counts from 0 to the value once. Shows the final value at once when the in-site motion switch is off. */
export function CountUp({ value, format, duration = 900 }: { value: number; format: (n: number) => string; duration?: number }) {
  const [shown, setShown] = useState(value);
  const first = useRef(true);
  const [popped, setPopped] = useState(false);

  useEffect(() => {
    const skip = motionReduced() || !Number.isFinite(value) || value <= 0;
    if (skip || !first.current) {
      first.current = false;
      setShown(value);
      return;
    }
    first.current = false;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(Number.isInteger(value) ? Math.round(value * eased) : Math.round(value * eased * 100) / 100);
      if (t < 1) raf = requestAnimationFrame(tick);
      else setPopped(true);
    };
    setShown(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return <span aria-label={format(value)} className={popped ? "value-pop" : undefined} onAnimationEnd={() => setPopped(false)}>{format(shown)}</span>;
}
