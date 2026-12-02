"use client";

import { useEffect } from "react";

const KEY = "orderly.visit.v1";

/** Tells the server about a new browser once. Runs when the browser is idle; no UI, no effect on page speed. */
export function VisitBeacon() {
  useEffect(() => {
    try {
      if (localStorage.getItem(KEY)) return;
    } catch {
      return;
    }
    const send = () => {
      fetch("/api/visit", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: location.pathname, referrer: document.referrer.slice(0, 200) }) })
        .then(() => {
          try {
            localStorage.setItem(KEY, "1");
          } catch {}
        })
        .catch(() => {});
    };
    const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    if (idle) idle(send, { timeout: 5000 });
    else setTimeout(send, 3000);
  }, []);
  return null;
}
