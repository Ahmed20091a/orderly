"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Mascot } from "./mascot";
import { watchPage } from "./mascot-events";
import { setBotStatus } from "./mascot-status";

const MascotModel = dynamic(() => import("./mascot-model"), { ssr: false, loading: () => null });

type Hints = { saveData?: boolean; effectiveType?: string };

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * The animated flat robot is always there. On a wide screen with WebGL the 3D robot loads in the background
 * (about 1.4 MB) and fades in on top when it is ready. With reduced motion on it keeps only the gentle float and look-around (no spin, hop or jump). If it fails or is slow, nothing changes on screen.
 */
export function MascotSwitch() {
  const [rich, setRich] = useState(false);
  const [calm, setCalm] = useState(false);
  const [ready, setReady] = useState(false);
  const flat = useRef<HTMLDivElement>(null);
  const [pct, setPct] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [slowHint, setSlowHint] = useState(false);
  const tries = useRef(0);
  const fail = useCallback((why: string) => {
    setReady(false);
    setBotStatus(`فشل: ${why}`);
    if (tries.current < 2) {
      tries.current += 1;
      setTimeout(() => setAttempt((m) => m + 1), 2500);
    } else {
      setRich(false);
    }
  }, []);
  const done = useCallback(() => {
    setReady(true);
    setBotStatus("شغال");
  }, []);
  const progress = useCallback((p: number) => {
    setPct(p);
    setBotStatus(`تحميل ${p}%`);
  }, []);
  useEffect(() => {
    if (!rich || ready) return;
    const t = setTimeout(() => setSlowHint(true), 1500);
    return () => clearTimeout(t);
  }, [rich, ready]);

  useEffect(() => {
    const nav = navigator as Navigator & { connection?: Hints };
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.classList.contains("reduce-motion");
    const wide = window.matchMedia("(min-width: 1024px)").matches;
    const saver = Boolean(nav.connection?.saveData);
    setCalm(reduced);
    if (!wide || saver || !hasWebGL()) return;
    // Keep the 1.4 MB 3D robot off the critical path. It waits until the page has
    // finished loading and the browser is idle, so it never competes with the
    // page's own scripts, fonts and data. Nothing changes on screen if it is late.
    let cancelled = false;
    const start = () => {
      if (cancelled) return;
      const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
        .requestIdleCallback;
      if (idle)
        idle(() => {
          if (!cancelled) setRich(true);
        }, { timeout: 3000 });
      else
        setTimeout(() => {
          if (!cancelled) setRich(true);
        }, 1200);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("load", start);
    };
  }, []);

  // flat robot: eyes follow the pointer, quick wiggle while typing
  useEffect(() => {
    const el = flat.current;
    if (!el || ready) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = watchPage((s) => {
      const r = el.getBoundingClientRect();
      if ((s.kind === "move" || s.kind === "focus") && s.x !== undefined && s.y !== undefined) {
        const nx = Math.max(-1, Math.min(1, (s.x - (r.left + r.width / 2)) / 500));
        const ny = Math.max(-1, Math.min(1, (s.y - (r.top + r.height / 2)) / 400));
        el.style.setProperty("--lx", `${(nx * 6).toFixed(1)}px`);
        el.style.setProperty("--ly", `${(ny * 4).toFixed(1)}px`);
      } else if (s.kind === "type" || s.kind === "submit") {
        el.classList.add("bot-excited");
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => el.classList.remove("bot-excited"), 900);
      }
    });
    return () => {
      stop();
      if (timer) clearTimeout(timer);
    };
  }, [ready]);

  return (
    <div className="relative mx-auto h-full w-full">
      <div ref={flat} className={`absolute inset-0 flex items-center justify-center transition-opacity duration-700 ${ready ? "opacity-0" : "opacity-100"}`}>
        <Mascot className="auth-rise mx-auto h-[78%] w-auto" />
      </div>
      {rich && !ready && slowHint ? (
        <p className="absolute inset-x-0 bottom-1 z-10 text-center text-[11.5px] text-white/60" role="status">
          جاري تحميل الروبوت المجسم {pct > 0 ? `${pct}%` : ""}
        </p>
      ) : null}
      {rich ? (
        <div className={`absolute inset-0 transition-opacity duration-700 ${ready ? "opacity-100" : "opacity-0"}`}>
          <MascotModel key={attempt} calm={calm} onFail={fail} onReady={done} onProgress={progress} />
        </div>
      ) : null}
    </div>
  );
}
