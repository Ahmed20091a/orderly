# Refund reconciliation (0108/0109)

Orderly never moves money. `payment_status = 'refunded'` is a label, and `order_refunds`
records the money side. The real return happens outside the app (cash on delivery, or a
manual refund in the Paymob dashboard for card payments).

## Lifecycle

1. Seller flips the order's payment status to "تسجيل استرداد" (refunded).
   - The `orders_refund_record` trigger creates exactly one `order_refunds` row:
     `state = pending`, `method = full`, `amount = order total`, `created_by = seller`.
     Creation is idempotent (primary key on order_id, `on conflict do nothing`), so
     repeats and concurrent requests still yield one record.
   - Legacy refunded orders (pre-0108) were backfilled by 0109 as `completed` records.
2. The seller returns the money outside Orderly.
3. The seller confirms the outcome with `seller_mark_refund_state(order, 'completed' | 'failed', reason?)`.
   - `pending -> completed | failed` only; both finals are final. Nothing reaches
     `completed` without this explicit manual confirmation.
   - Records are never deleted; a failed refund stays visible with its reason.
   - Every state change writes an `order.refund_state` audit row.

## Revenue semantic

- Revenue (dashboard top cards and the profit report) excludes a refunded order ONLY
  when its refund record is `completed` (or it is a legacy refund with no record).
- `pending` and `failed` refunds still count as revenue: the money has not left.
- Cost lines in the profit report still count a refunded delivered order's item costs;
  a refund does not undo shipping or stock cost.

## Weekly reconciliation procedure (manual returns)

1. List open refunds: `select o.public_id, r.amount, r.state, r.created_at from order_refunds r join orders o on o.id = r.order_id where r.state = 'pending' order by r.created_at;`
2. For each pending row, check the money actually left (cash log, or the Paymob
   dashboard refund receipt for card payments).
3. Mark each one `completed` (money returned) or `failed` (with the reason). If Paymob
   shows a refund with no matching Orderly row, find the order by its Paymob transaction
   reference and record/confirm it before the next report.
4. A refund older than 7 days still pending is an exception: chase the courier/customer
   or mark it failed with the reason.

## Partial refunds

Not exposed yet. The schema enforces one record per order with `amount <= order total`,
so cumulative refunds can never exceed the captured amount by construction. When partial
refunds ship, the creation path must validate `0 < amount <= order total` and the table
moves to a surrogate key with a cumulative-sum check.

## Known test entry: legacy refund 160.00 (order d960f466)

Status: closed as a TEST entry by the owner decision of 2 Dec 2026 (WhatsApp approval relayed 14:55 EET). No money moved. Do not chase it in the weekly reconciliation.

What the database shows (read-only check, 2 Dec 2026):
- The order is on the closed paytest3 test store, source storefront, payment method cash, one test item "منتج تجريبي" (100.00 + 60.00 shipping = 160.00), customer "Audit Sync Customer".
- It was created 2 Dec 2026 04:17 EET, between two other "Audit ..." test orders (04:01 and 04:20), during the overnight audit rounds.
- It has no Paymob order id and no order_payments row, so no card or gateway payment existed.
- Its payment status was set to refunded at 04:34 EET. The refund record (full, completed, created_by empty, no reason) was made at 05:11 EET by the 0109 backfill from that flag. It is a label, not a refund action by a person.

Not provable: who placed the order and who set it to refunded (anonymous storefront orders keep no actor, and the change predates the refund tables). Treat it as a test order. The record is left in place because refund records are append-only by design; it is the only legacy refund in the system.
