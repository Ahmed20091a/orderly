# Decision: paid orders are locked for the merchant

Owner decision, confirmed by Ahmed through the main agent on 2026-12-01. This is the permanent rule, not a temporary guard.

- Once an order is paid (or refunded), the merchant cannot reject it or otherwise play with it.
  `review_order` refuses `reject` with `paid_order_cannot_reject` (migration 0080).
- The order's lines are frozen for the merchant: no item insert, update, or delete, and no
  delete+insert through `update_order_details` (migration 0076, `order_final`).
- Any change after payment (cancel, refund, what to do after delivery) is a separate,
  explicit merchant-decided step. A refund flow is planned and not yet built; until then a
  refund is done with the payment provider first.

Coverage: `scripts/finality-check.mjs` refuses item edits on paid and refunded orders and
refuses `review_order(..., 'reject')` on both, and checks the order is untouched afterwards.
