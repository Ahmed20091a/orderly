"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dropPushSubscriptionAction, savePushSubscriptionAction } from "@/app/actions/admin-help";

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>;
}

type State = "unsupported" | "off" | "on" | "denied" | "busy";

/** تفعيل الإشعارات: subscribes this device for admin push alerts (new tickets and messages). */
export function PushToggle() {
  const [state, setState] = useState<State>("busy");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (alive) setState("unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        if (alive) setState("denied");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js").catch(() => null);
      const sub = reg ? await reg.pushManager.getSubscription().catch(() => null) : null;
      if (alive) setState(sub ? "on" : "off");
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function subscribe() {
    setState("busy");
    setError("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
      const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error("bad_sub");
      const res = await savePushSubscriptionAction({ endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth });
      if (!res.ok) {
        setError(res.error);
        setState("off");
        return;
      }
      setState("on");
    } catch {
      setError("تعذر تفعيل الإشعارات على الجهاز ده");
      setState("off");
    }
  }

  async function unsubscribe() {
    setState("busy");
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await dropPushSubscriptionAction(sub.endpoint);
        await sub.unsubscribe().catch(() => undefined);
      }
      setState("off");
    } catch {
      setState("on");
    }
  }

  if (state === "unsupported") return null;
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-2">
      {state === "on" ? (
        <Button variant="outline" size="sm" onClick={unsubscribe}>
          <BellOff className="h-4 w-4" />
          الإشعارات شغالة — إيقاف
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={subscribe} loading={state === "busy"} disabled={state === "denied"}>
          <Bell className="h-4 w-4" />
          {state === "denied" ? "الإشعارات ممنوعة من المتصفح" : "تفعيل الإشعارات"}
        </Button>
      )}
      {error && <span className="text-[12px] font-semibold text-red-600">{error}</span>}
      {state === "denied" && (
        <ol className="w-full list-decimal space-y-1 rounded-xl border border-slate-200 bg-white px-8 py-3 text-[12.5px] leading-6 text-ink-soft">
          <li>اضغط على أيقونة القفل 🔒 اللي جنب عنوان الموقع فوق.</li>
          <li>اختار «إعدادات الموقع» (Site settings).</li>
          <li>افتح «الإشعارات» (Notifications) واختار «السماح» (Allow).</li>
          <li>ارجع للصفحة واعمل تحديث، وبعدها اضغط «تفعيل الإشعارات».</li>
        </ol>
      )}
    </span>
  );
}
