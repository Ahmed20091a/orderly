import * as webpush from "web-push";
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

export async function notifyAdmins(title: string, body: string): Promise<boolean> {
  // Best-effort only: a push failure must never fail the ticket/message request.
  try {
    if (!configured()) return false;
  } catch {
    return false;
  }
  let subs: Awaited<ReturnType<typeof serviceRpc>>;
  try {
    subs = await serviceRpc("list_push_subscriptions", {});
  } catch {
    return false;
  }
  if (subs.error || !Array.isArray(subs.data)) return false;
  const payload = JSON.stringify({ title, body, url: "/admin/help" });
  // true when at least one subscription was ACCEPTED by the push service (a 2xx from the
  // endpoint), not delivered to or read on the device; callers may treat that as delivered
  const results = await Promise.allSettled(
    (subs.data as Sub[]).map(async (s) => {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 300 });
    }),
  );
  const sent = results.some((r) => r.status === "fulfilled");
  // drop dead endpoints after counting, so a removed device never flips a send to failed
  await Promise.allSettled(
    (subs.data as Sub[]).map(async (s, i) => {
      const r = results[i];
      if (r.status !== "rejected") return;
      const code = (r.reason as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) await serviceRpc("drop_push_subscription", { p_endpoint: s.endpoint });
    }),
  );
  return sent;
}
