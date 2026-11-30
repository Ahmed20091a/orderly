"use client";

import { useEffect } from "react";

const RELOAD_KEY = "orderly-reload-once";

/** Shown when a page fails in the browser. A stale script after an update is fixed by one reload. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    const stale = /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported|Importing a module script failed/i.test(
      `${error.name} ${error.message}`,
    );
    if (!stale) {
      fetch("/api/client-error", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: error.name, message: error.message, digest: error.digest ?? "", path: window.location.pathname }),
        keepalive: true,
      }).catch(() => undefined);
    }
    try {
      if (stale && !sessionStorage.getItem(RELOAD_KEY)) {
        sessionStorage.setItem(RELOAD_KEY, "1");
        window.location.reload();
      }
    } catch {
      /* storage can be blocked; the button below still works */
    }
  }, [error]);

  return (
    <main className="grid min-h-screen place-items-center bg-sand-50 px-4 text-center">
      <div className="max-w-sm">
        <h1 className="text-xl font-extrabold text-ink">حصلت مشكلة في تحميل الصفحة</h1>
        <p className="mt-2 text-sm leading-7 text-ink-soft">
          ممكن يكون الموقع اتحدّث للتو. جرّب تحدّث الصفحة، ولو المشكلة فضلت ابعتلنا من صفحة التواصل.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-700">
            تحديث الصفحة
          </button>
          <button type="button" onClick={() => reset()} className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-bold text-ink hover:bg-slate-50">
            حاول تاني
          </button>
        </div>
      </div>
    </main>
  );
}
