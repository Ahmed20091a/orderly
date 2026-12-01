import webpush from "web-push";
import { serviceRpc } from "@/lib/supabase/server";

/**
 * Web push to admin devices. Subscriptions live in public.push_subscriptions (admin-scoped writes,
 * service-role reads). Payloads carry no PII beyond the visitor's name; dead endpoints are dropped.
 */
let ready = false;

function configured(): boolean {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  if (!ready) {
    try {
      webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:support@orderly-eg.vercel.app", pub, priv);
    } catch {
      // Bad key material must never break the request that triggered the notification.
      return false;
    }
    ready = true;
  }
  return true;
}

type Sub = { endpoint: string; p256dh: string; auth: string };

export async function notifyAdmins(title: string, body: string): Promise<void> {
  // Best-effort only: a push failure must never fail the ticket/message request.
  try {
    if (!configured()) return;
  } catch {
    return;
  }
  let subs: Awaited<ReturnType<typeof serviceRpc>>;
  try {
    subs = await serviceRpc("list_push_subscriptions", {});
  } catch {
    return;
  }
  if (subs.error || !Array.isArray(subs.data)) return;
  const payload = JSON.stringify({ title, body, url: "/admin/help" });
  await Promise.allSettled(
    (subs.data as Sub[]).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 300 });
      } catch (e) {
        const code = (e as { statusCode?: number })?.statusCode;
        // 404/410: the subscription is gone for good — remove it.
        if (code === 404 || code === 410) await serviceRpc("drop_push_subscription", { p_endpoint: s.endpoint });
      }
    }),
  );
}
