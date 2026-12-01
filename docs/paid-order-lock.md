# Decision: paid orders are locked for the merchant

Owner decision, confirmed by Ahmed through the main agent on 2026-12-01. This is the permanent rule, not a temporary guard.

- Once an order is paid (or refunded), the merchant cannot reject it or otherwise play with it.
  `review_order` refuses `reject` with `paid_order_cannot_reject` (migration 0080).
- The order's lines are frozen for the merchant: no item insert, update, or delete, and no
  delete+insert through `update_order_details` (migration 0076, `order_final`).
- Any change after payment (refund, what to do after delivery) is a separate,
  explicit merchant-decided step. A refund flow is planned and not yet built; until then a
  refund is done with the payment provider first.
- "ملغي" (cancelled) is a normal status the merchant picks on any order, paid orders
  included (Ahmed, 2026-12-01 ~14:06: a status value like the other statuses, not a
  separate button; not restricted to refunded orders). It is a label only: payment_status,
  total and items do not move, and every guard above stays in force. Marking a paid or
  refunded order cancelled writes an audit entry (who, when, from-status, payment state,
  and the reason note when the merchant types one in the same save; migration 0084,
  `order.paid_cancelled`). Cancelling an unpaid order stays ordinary and unaudited.

Coverage: `scripts/finality-check.mjs` refuses item edits on paid and refunded orders and
refuses `review_order(..., 'reject')` on both, and checks the order is untouched afterwards.
`scripts/paid-cancel-check.mjs` proves the label is settable on a paid order, the audit row
and its note rule, that no money or lines can move on the cancel path, that another merchant
cannot cancel or forge an audit row, and that service/owner paths are not audited as
merchant cancels.
