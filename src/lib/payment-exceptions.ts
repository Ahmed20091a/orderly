import { serviceRpc } from "@/lib/supabase/server";
import { notifyOwnerPaymentException, notifyOwnerPaymentExceptionDeadLetter } from "@/lib/owner-notify";
import { notifyAdmins } from "@/lib/push";
import { logServerError } from "@/lib/server-log";

/**
 * Drains the payment-exception outbox: sends every due pending notification
 * (bounded backoff is enforced by list_pending_payment_exceptions), records
 * each attempt back on the row, then sends the one-time dead-letter alert for
 * rows that exhausted all retries. Best-effort: a single failure is recorded
 * on its row and never thrown to the caller.
 *
 * Called by the daily cron and opportunistically by the Paymob webhook: the
 * hosting plan runs a cron at most once a day, so webhook traffic is what
 * gives failed sends a shorter retry in practice.
 */
export async function drainPaymentExceptions(maxRows = 20) {
  const stats = { attempted: 0, sent: 0, deadLetters: 0 };
  const pending = await serviceRpc("list_pending_payment_exceptions", { p_limit: maxRows });
  for (const row of (pending.data ?? []) as { outcome: string; amount_cents: number; provider_txn: string | null }[]) {
    stats.attempted++;
    const ok = await notifyOwnerPaymentException(row.outcome, row.amount_cents).catch(() => false);
    if (row.provider_txn) await serviceRpc("record_payment_exception_attempt", { p_txn: row.provider_txn, p_sent: ok });
    if (ok) stats.sent++;
  }
  // one alert per dead-lettered row, marked ONLY after confirmation through EITHER channel
  // (email sent, or push accepted by the push service; each tracked on its own column): the claim takes a short lease
  // and works by notification id, so rows without a provider_txn are covered; a row that
  // exhausts its 10 attempts is flagged alert_exhausted_at, never marked as delivered
  const failed = await serviceRpc("claim_failed_payment_exceptions", { p_limit: 20 });
  for (const row of (failed.data ?? []) as { id: string; outcome: string; amount_cents: number; attempts: number }[]) {
    const emailOk = await notifyOwnerPaymentExceptionDeadLetter(row.outcome, row.amount_cents, row.attempts).catch((e) => {
      logServerError("payment-exception alert email failed", e);
      return false;
    });
    const pushOk = await notifyAdmins("مدفوعة محتاجة مراجعة", `عملية ${row.outcome} استنفدت كل محاولات الإشعار — راجع صفحة مراجعة المدفوعات`).catch((e) => {
      logServerError("payment-exception alert push failed", e);
      return false;
    });
    const marked = await serviceRpc("mark_payment_exception_alert", { p_id: row.id, p_email: emailOk, p_push: pushOk });
    if (marked.error) {
      logServerError("payment-exception alert mark failed", marked.error.message ?? marked.error);
      continue;
    }
    // counted only when the UPDATE matched: a no-op means a concurrent claim or a state
    // change (already alerted / exhausted / recovered) handled the row, not this drain
    if (marked.data === true) stats.deadLetters++;
  }
  return stats;
}
