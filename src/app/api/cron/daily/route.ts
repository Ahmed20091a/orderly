import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { randomBytes } from "node:crypto";
import { serviceRpc, updateAuthUser } from "@/lib/supabase/server";
import { sendMail } from "@/lib/mailer";
import { syncShopify } from "@/lib/platforms/pull-sync";
import { proxyMode } from "@/lib/client-ip";
import { digestMail } from "@/lib/owner-notify";
import { drainPaymentExceptions } from "@/lib/payment-exceptions";

export const dynamic = "force-dynamic";
// up to 50 stores x 4 pages x 10 s worst case plus the digest: ask for the 60 s the platform allows
export const maxDuration = 60;

function authorized(header: string | null) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Called once a day by the platform scheduler. Emails the owner the daily numbers. */
export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"))) return new NextResponse(null, { status: 401 });
  // security work first: a missing owner address or a failing digest must never postpone ending sessions
  const stuck = await serviceRpc("list_pending_google_rotations", { p_older_than_minutes: 10 });
  const rotations = { attempted: 0, ok: 0, failed: 0 };
  // finish password rotations that a Google link left unfinished; one failing user never stops the others
  for (const row of (stuck.data ?? []).slice(0, 50)) {
    rotations.attempted++;
    // claim atomically: a concurrent OAuth callback rotation or another worker skips this row
    const claimed = await serviceRpc("claim_google_rotation", { p_user: row.user_id });
    const token = claimed.error || !claimed.data ? null : claimed.data;
    if (token === null) continue;
    const done = await updateAuthUser(row.user_id, { password: randomBytes(32).toString("hex") }).catch(() => null);
    const revoked = done?.ok ? await serviceRpc("revoke_user_sessions", { p_user: row.user_id }) : null;
    if (!done?.ok || !revoked || revoked.error) {
      rotations.failed++;
      continue;
    }
    // success counts only after the marker is CONFIRMED cleared; otherwise it stays retryable and counts as failed
    const cleared = await serviceRpc("finish_google_rotation", { p_user: row.user_id, p_token: token });
    if (!cleared.error && cleared.data === true) rotations.ok++;
    else rotations.failed++;
  }
  if (stuck.error) rotations.failed++;
  const to = process.env.OWNER_NOTIFY_EMAIL;
  if (!to) return NextResponse.json({ ok: false, rotations }, { status: 503 });
  const { data, error } = await serviceRpc("daily_digest", {});
  if (error || !data) return NextResponse.json({ ok: false, rotations }, { status: 500 });
  // retention for the "other platform" requests; a failure here must not stop the digest
  const purgeA = await serviceRpc("purge_platform_requests", {});
  const purgeB = await serviceRpc("purge_platform_events", {});
  // support-chat lifecycle: auto-end quiet conversations, delete ended ones past retention
  const helpSweep = await serviceRpc("help_sweep", {});
  const purgeFailed = Boolean(purgeA.error || purgeB.error || helpSweep.error);
  // daily pull for stores connected with an API key; one failing store never stops the others
  const due = await serviceRpc("list_due_platform_pulls", {});
  const pulls = { attempted: 0, ok: 0, failed: 0 };
  for (const row of ((due.data ?? []) as { seller_id: string; platform: string }[]).slice(0, 50)) {
    if (row.platform !== "shopify") continue;
    pulls.attempted++;
    const r = await syncShopify(row.seller_id).catch(() => null);
    if (r && r.status === "ok") pulls.ok++;
    else pulls.failed++;
  }
  // retry due payment-exception notifications the webhook could not deliver; the outbox row
  // is the durable record, every attempt is written back to it, bounded backoff is enforced
  // by list_pending_payment_exceptions, and dead-lettered rows alert the owner once
  const exceptions = await drainPaymentExceptions();
  // MFA reminder (round-8 reviewer item): one digest line while the admin has no TOTP factor
  const totp = await serviceRpc("admin_totp_enrolled", {});
  const mail = digestMail(data as never, totp.data === true ? true : totp.data === false ? false : null);
  const sent = await sendMail(to, "ملخص Orderly اليومي", mail.text, process.env, mail.html);
  const healthy = sent && rotations.failed === 0;
  return NextResponse.json({ ok: healthy, purge: purgeFailed ? "failed" : "ok", proxy: proxyMode() === "none" ? "untrusted" : "ok", pulls, rotations, exceptions, help: helpSweep.data ?? undefined }, { status: healthy ? 200 : 502 });
}
