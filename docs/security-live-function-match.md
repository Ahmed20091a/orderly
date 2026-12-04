# Live DB vs migrations — function match (condition 2 evidence)

Generated from the LIVE database (pg_proc) and supabase/migrations (142 files), 2026-12-04T21:59:58.967Z.
Functions matched by name + parameter count; last migration definition wins; drops honored.

- Functions expected from migrations: 157
- Functions live in public schema: 157
- Missing live (in migrations, not in DB): 0
- Parameter-count drift: 0
- Extra live (in DB, no migration defines them): 0

## Missing live
(none)

## Parameter drift
(none)

## Extra live
(none)

Drops honored (16):
- 0004_round2_hardening.sql: drop consume_rate_limit(3 params)
- 0004_round2_hardening.sql: drop audit_log_append_only(0 params)
- 0008_store_pricing_leads.sql: drop submit_store_order(4 params)
- 0019_commerce_safety.sql: drop submit_store_order(5 params)
- 0058_rotation_claim_atomic.sql: drop set_google_rotation(2 params)
- 0068_suspension_guards_and_dead_overloads.sql: drop help_admin_reply(3 params)
- 0068_suspension_guards_and_dead_overloads.sql: drop google_use_nonce(1 params)
- 0070_payment_exceptions.sql: drop record_gateway_payment(6 params)
- 0071_rotation_fence.sql: drop claim_google_rotation(1 params)
- 0077_currency_and_rotation_audit.sql: drop record_gateway_payment(8 params)
- 0097_reviewer_round5.sql: drop rate_feedback(2 params)
- 0100_reviewer_round9.sql: drop claim_failed_payment_exceptions(1 params)
- 0100_reviewer_round9.sql: drop mark_payment_exception_alert(2 params)
- 0101_reviewer_round10.sql: drop mark_payment_exception_alert(3 params)
- 0105_subscription_plans.sql: drop admin_list_sellers(0 params)
- 0122_finish_pull_single_cursor_write.sql: drop finish_platform_pull(4 params)
