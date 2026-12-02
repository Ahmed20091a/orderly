import { serviceRpc } from "@/lib/supabase/server";
import { notifyOwnerPaymentException, notifyOwnerPaymentExceptionDeadLetter } from "@/lib/owner-notify";
import { notifyAdmins } from "@/lib/push";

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
  // one alert per dead-lettered row, marked ONLY after a confirmed send: the claim takes a
  // short lease, mark_payment_exception_alert writes the real outcome back per row (a failed
  // alert is retried with bounded backoff), and a push reaches admin devices on every attempt
  // as a second channel alongside the email
  const failed = await serviceRpc("claim_failed_payment_exceptions", { p_limit: 20 });
  for (const row of (failed.data ?? []) as { outcome: string; amount_cents: number; provider_txn: string | null; attempts: number }[]) {
    const ok = await notifyOwnerPaymentExceptionDeadLetter(row.outcome, row.amount_cents, row.attempts).catch(() => false);
    await notifyAdmins("مدفوعة محتاجة مراجعة", `عملية ${row.outcome} استنفدت كل محاولات الإشعار — راجع صفحة مراجعة المدفوعات`).catch(() => null);
    if (row.provider_txn) await serviceRpc("mark_payment_exception_alert", { p_txn: row.provider_txn, p_delivered: ok });
    stats.deadLetters++;
  }
  return stats;
}
