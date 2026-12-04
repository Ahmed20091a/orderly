# Database function audit

Generated from the live database on 2026-12-04 by `scripts/function-audit.mjs`, which reads `pg_proc`, `aclexplode`, the function bodies, `pg_policies` and `pg_class`. 157 functions in `public`.

Every function is listed with its signature, whether it is `SECURITY DEFINER`, its `search_path` pin, the API roles that may execute it, and the caller check inside it. A `SECURITY DEFINER` function runs as the owner, so row level security does not apply inside it: the check in the body is the only gate, which is why each one is listed with its guard.

## Rules this audit holds every function to

1. A `SECURITY DEFINER` function pins `search_path` (`public, pg_temp`, plus `auth` where it reads `auth.users` or `auth.sessions`). No definer function relies on the caller's path.
2. No `SECURITY DEFINER` function is executable by `anon`, and `anon` cannot create objects in `public`.
3. Every signed-in callable function reads the caller from `auth.uid()` or runs the admin check. `free_plan_limit()` is the single exception: it returns a public number.
4. Every admin function that changes data or reads private data runs `assert_admin_aal2()`. The five sign-in probes run `is_admin()` instead, because they are what produces the second factor.
5. Merchant-facing functions check `auth.uid()` and refuse a suspended account through `seller_is_suspended()`. The restrictive policies on the merchant tables do not protect a definer function, so the guard in the body is what enforces the freeze.

## Summary

| class | functions |
| --- | --- |
| Admin surface (aal2-gated) | 24 |
| Admin sign-in probes (aal1 by design) | 5 |
| Merchant / signed-in surface | 15 |
| Server-only (service_role) | 66 |
| Invoker-rights helpers | 11 |
| Trigger and internal functions | 32 |
| Owner-only | 4 |

## Admin surface (aal2-gated)

| function | definer | search_path | executable by | caller check |
| --- | --- | --- | --- | --- |
| `admin_audit_log(p_limit integer)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_create_replacement(p_code text, p_reason text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_drop_push_subscription(p_endpoint text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_get_settings()` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_list_feedback()` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_list_sellers()` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_lookup_order(p_code text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_payment_exceptions()` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_record_totp_signin()` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_review_payment_exception(p_id uuid, p_state text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_revoke_seller_plan(p_seller uuid)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_set_feedback_state(p_id uuid, p_action text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_set_seller_plan(p_seller uuid, p_monthly_limit integer, p_expires_at timestamp with time zone, p_note text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_set_seller_status(p_seller_id uuid, p_status text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_stats()` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `admin_update_settings(p_settings jsonb)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `help_admin_delete(p_ticket uuid)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `help_admin_end(p_ticket uuid, p_text text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `help_admin_mark_read(p_ticket uuid)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `help_admin_note(p_ticket uuid, p_body text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `help_admin_reply(p_ticket uuid, p_body text, p_label text, p_author text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `help_admin_set_status(p_ticket uuid, p_status text)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |
| `help_list_tickets(p_limit integer)` | yes | pinned | authenticated | assert_admin_aal2 (admin + aal2) |

## Admin sign-in probes (aal1 by design)

| function | definer | search_path | executable by | caller check |
| --- | --- | --- | --- | --- |
| `admin_access()` | yes | pinned | authenticated | is_admin() |
| `admin_email_verified()` | yes | pinned | authenticated | auth.uid() |
| `admin_issue_email_code(p_hash text)` | yes | pinned | authenticated | is_admin() |
| `admin_totp_required()` | yes | pinned | authenticated,service_role | auth.uid() |
| `admin_verify_email_code(p_hash text)` | yes | pinned | authenticated | is_admin() |

## Merchant / signed-in surface

| function | definer | search_path | executable by | caller check |
| --- | --- | --- | --- | --- |
| `assert_admin_aal2()` | yes | pinned | authenticated | is_admin() |
| `customer_orders()` | yes | pinned | authenticated | auth.uid() |
| `free_plan_limit()` | yes | pinned | authenticated,service_role | none |
| `list_platform_connections()` | yes | pinned | authenticated | auth.uid() + suspension |
| `list_platform_pull()` | yes | pinned | authenticated | auth.uid() + suspension |
| `my_plan()` | yes | pinned | authenticated | auth.uid() |
| `remove_platform_connection(p_platform text)` | yes | pinned | authenticated | auth.uid() + suspension |
| `request_platform(p_name text)` | yes | pinned | authenticated | auth.uid() + suspension |
| `review_order(p_order_id uuid, p_decision text)` | yes | pinned | authenticated | auth.uid() + suspension |
| `save_source_step(p_platform text, p_step integer, p_skipped boolean, p_done boolean)` | yes | pinned | authenticated | auth.uid() + suspension |
| `seller_is_active()` | yes | pinned | authenticated | auth.uid() |
| `seller_is_suspended()` | yes | pinned | authenticated | auth.uid() |
| `seller_mark_refund_state(p_order uuid, p_state text, p_reason text)` | yes | pinned | authenticated | auth.uid() |
| `set_gateway_enabled(p_gateway text, p_enabled boolean)` | yes | pinned | authenticated | auth.uid() |
| `set_store(p_slug text, p_open boolean)` | yes | pinned | authenticated | auth.uid() + suspension |

## Server-only (service_role)

| function | definer | search_path | executable by | caller check |
| --- | --- | --- | --- | --- |
| `account_exists_by_email(p_email text)` | yes | pinned | service_role | none |
| `admin_totp_enrolled()` | yes | pinned | service_role | none |
| `advance_platform_pull_cursor(p_seller uuid, p_platform text, p_id bigint)` | yes | pinned | service_role | none |
| `anonymize_customer(p_user uuid)` | yes | pinned | service_role | none |
| `audit_auth_signin(p_outcome text, p_identity_hash text)` | yes | pinned | service_role | none |
| `audit_google_rotation_failed(p_user uuid, p_reason text)` | yes | pinned | service_role | none |
| `capture_lead(p_slug text, p_name text, p_phone text, p_lines jsonb)` | yes | pinned | service_role | none |
| `check_reset_code(p_user uuid, p_hash text)` | yes | pinned | service_role | none |
| `check_signup_code(p_user uuid, p_hash text)` | yes | pinned | service_role | none |
| `claim_failed_payment_exceptions(p_limit integer)` | yes | pinned | service_role | none |
| `claim_first_admin(p_user_id uuid)` | yes | pinned | service_role | none |
| `claim_google_rotation(p_user uuid)` | yes | pinned | service_role | none |
| `complete_google_profile(p_user uuid, p_type text, p_name text, p_phone text)` | yes | pinned | service_role | none |
| `confirmed_user_by_email(p_email text)` | yes | pinned | service_role | none |
| `consume_rate_limit(p_scope text, p_identity_hash text, p_limit integer, p_window_seconds integer)` | yes | pinned | service_role | none |
| `daily_digest()` | yes | pinned | service_role | none |
| `drop_push_subscription(p_endpoint text)` | yes | pinned | service_role | assert_admin_aal2 (admin + aal2) |
| `finish_google_rotation(p_user uuid, p_token uuid)` | yes | pinned | service_role | none |
| `finish_platform_pull(p_seller uuid, p_platform text, p_status text, p_since timestamp with time zone, p_since_id bigint)` | yes | pinned | service_role | none |
| `gateway_sealed_for(p_seller uuid, p_gateway text)` | yes | pinned | service_role | none |
| `get_gateway_for_webhook(p_seller uuid, p_gateway text)` | yes | pinned | service_role | none |
| `get_platform_connection(p_token text, p_platform text)` | yes | pinned | service_role | none |
| `get_platform_pull(p_seller uuid, p_platform text)` | yes | pinned | service_role | none |
| `get_public_order(p_public_id text)` | yes | pinned | service_role | none |
| `get_public_store(p_slug text)` | yes | pinned | service_role | none |
| `get_quote_data(p_slug text)` | yes | pinned | service_role | none |
| `google_account_state(p_user uuid)` | yes | pinned | service_role | none |
| `google_new_nonce(p_nonce text, p_ttl_seconds integer)` | yes | pinned | service_role | none |
| `google_rotation_pending(p_user uuid)` | yes | pinned | service_role | none |
| `google_use_nonce(p_nonce text, p_user uuid)` | yes | pinned | service_role | none |
| `help_add_message(p_ticket uuid, p_claim text, p_body text)` | yes | pinned | service_role | none |
| `help_close_ticket(p_ticket uuid, p_claim text)` | yes | pinned | service_role | none |
| `help_open_ticket(p_name text, p_phone text, p_topic text, p_body text, p_user uuid, p_seller uuid)` | yes | pinned | service_role | auth.uid() |
| `help_staff_reply(p_ticket uuid, p_label text, p_body text)` | yes | pinned | service_role | none |
| `help_sweep()` | yes | pinned | service_role | none |
| `help_ticket_thread(p_ticket uuid, p_claim text)` | yes | pinned | service_role | none |
| `help_visitor_delete(p_ticket uuid, p_claim text)` | yes | pinned | service_role | none |
| `ingest_platform_order(p_token text, p_platform text, p_external_id text, p_customer jsonb, p_items jsonb, p_shipping numeric, p_discount numeric)` | yes | pinned | service_role | none |
| `issue_reset_code(p_user uuid, p_hash text)` | yes | pinned | service_role | none |
| `issue_signup_code(p_user uuid, p_hash text)` | yes | pinned | service_role | none |
| `list_due_platform_pulls()` | yes | pinned | service_role | none |
| `list_open_products(p_q text, p_limit integer)` | yes | pinned | service_role | none |
| `list_open_stores(p_limit integer)` | yes | pinned | service_role | none |
| `list_pending_google_rotations(p_older_than_minutes integer)` | yes | pinned | service_role | none |
| `list_pending_payment_exceptions(p_limit integer)` | yes | pinned | service_role | none |
| `list_push_subscriptions()` | yes | pinned | service_role | none |
| `mark_payment_exception_alert(p_id uuid, p_email boolean, p_push boolean)` | yes | pinned | service_role | none |
| `prepare_gateway_checkout(p_public_id text, p_gateway text)` | yes | pinned | service_role | none |
| `prepare_signup_email(p_email text)` | yes | pinned | service_role | none |
| `purge_platform_events()` | yes | pinned | service_role | none |
| `purge_platform_requests()` | yes | pinned | service_role | none |
| `rate_feedback(p_id uuid, p_rating smallint, p_token text)` | yes | pinned | service_role | none |
| `record_csp_report(p_directive text, p_blocked_uri text, p_document_url text, p_disposition text, p_identity_hash text)` | yes | pinned | service_role | none |
| `record_gateway_intention(p_public_id text, p_paymob_order text)` | yes | pinned | service_role | none |
| `record_gateway_payment(p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean, p_paymob_order text, p_integration text, p_currency text)` | yes | pinned | service_role | none |
| `record_payment_exception_attempt(p_txn text, p_sent boolean)` | yes | pinned | service_role | none |
| `revoke_user_sessions(p_user uuid)` | yes | pinned | service_role | none |
| `save_platform_connection(p_seller uuid, p_platform text, p_token text, p_sealed text)` | yes | pinned | service_role | none |
| `save_platform_pull(p_seller uuid, p_platform text, p_host text, p_sealed text)` | yes | pinned | service_role | none |
| `set_gateway_enabled_verified(p_seller uuid, p_gateway text, p_enabled boolean, p_sealed_sha256 text)` | yes | pinned | service_role | none |
| `set_google_rotation(p_user uuid, p_pending boolean)` | yes | pinned | service_role | none |
| `store_reviews(p_slug text)` | yes | pinned | service_role | none |
| `submit_feedback_v2(p_body text, p_rating smallint, p_kind text, p_name text, p_store_slug text)` | yes | pinned | service_role | none |
| `submit_feedback(p_body text, p_rating smallint, p_kind text, p_name text, p_store_slug text)` | yes | pinned | service_role | none |
| `submit_store_order(p_slug text, p_customer jsonb, p_lines jsonb, p_user uuid, p_pricing jsonb, p_idem text)` | yes | pinned | service_role | none |
| `unconfirmed_user_by_email(p_email text)` | yes | pinned | service_role | none |

## Invoker-rights helpers

| function | definer | search_path | executable by | caller check |
| --- | --- | --- | --- | --- |
| `admin_session_id()` | no | pinned | owner only | none |
| `canonical_email(p_email text)` | no | pinned | owner only | none |
| `create_order(p_order jsonb, p_items jsonb)` | no | pinned | authenticated | auth.uid() |
| `free_plan_limit_max()` | no | pinned | owner only | none |
| `free_plan_limit_min()` | no | pinned | owner only | none |
| `jwt_role()` | no | pinned | owner only | none |
| `mask_customer_name(p_name text)` | no | pinned | owner only | none |
| `max_order_total()` | no | pinned | owner only | none |
| `reserved_store_slug(p text)` | no | pinned | owner only | none |
| `update_order_details(p_order_id uuid, p_order jsonb, p_items jsonb)` | no | pinned | authenticated | none |
| `validate_order_items(p_items jsonb)` | no | pinned | owner only | none |

## Trigger and internal functions

| function | definer | search_path | executable by | caller check |
| --- | --- | --- | --- | --- |
| `audit_log_sanitize()` | no | pinned | owner only | trigger (not callable) |
| `audit_order_change()` | yes | pinned | owner only | trigger (not callable) |
| `enforce_unique_email()` | yes | pinned | owner only | trigger (not callable) |
| `handle_new_user()` | yes | pinned (empty) | owner only | trigger (not callable) |
| `help_touch_ticket()` | yes | pinned | owner only | trigger (not callable) |
| `mark_google_link_rotation()` | yes | pinned | owner only | trigger (not callable) |
| `one_profile_guard()` | yes | pinned | owner only | trigger (not callable) |
| `order_items_final_guard()` | no | pinned | owner only | trigger (not callable) |
| `order_items_lock_pending()` | no | pinned | owner only | trigger (not callable) |
| `order_refunds_guard()` | yes | pinned | owner only | trigger (not callable) |
| `order_refunds_no_delete()` | no | pinned | owner only | trigger (not callable) |
| `orders_before_delete_quota()` | no | pinned | owner only | trigger (not callable) |
| `orders_before_insert()` | yes | pinned | owner only | trigger (not callable) |
| `orders_before_reopen()` | yes | pinned | owner only | trigger (not callable) |
| `orders_delete_final_guard()` | no | pinned | owner only | trigger (not callable) |
| `orders_guard_review()` | no | pinned | owner only | trigger (not callable) |
| `orders_insert_normalize()` | no | pinned | owner only | trigger (not callable) |
| `orders_paid_cancel_audit()` | yes | pinned | owner only | trigger (not callable) |
| `orders_payment_status_guard()` | no | pinned | owner only | trigger (not callable) |
| `orders_payment_transition_audit()` | yes | pinned | owner only | trigger (not callable) |
| `orders_payment_transition_guard()` | no | pinned | owner only | trigger (not callable) |
| `orders_protect_public_id()` | no | pinned | owner only | trigger (not callable) |
| `orders_refund_record()` | yes | pinned | owner only | trigger (not callable) |
| `orders_total_refund_lock()` | yes | pinned | owner only | trigger (not callable) |
| `platform_settings_direct_audit()` | yes | pinned | owner only | trigger (not callable) |
| `prevent_audit_mutation()` | no | pinned | owner only | trigger (not callable) |
| `products_limit()` | yes | pinned | owner only | trigger (not callable) |
| `recalculate_order_total()` | yes | pinned | owner only | trigger (not callable) |
| `seller_gateways_sync_pay_options()` | yes | pinned | owner only | trigger (not callable) |
| `seller_gateways_touch()` | no | pinned | owner only | trigger (not callable) |
| `store_configs_touch()` | no | pinned | owner only | trigger (not callable) |
| `touch_updated_at()` | no | pinned | owner only | trigger (not callable) |

## Owner-only

| function | definer | search_path | executable by | caller check |
| --- | --- | --- | --- | --- |
| `audit_log_purge(p_older_than interval)` | yes | pinned | owner only | none |
| `help_insert_transfer_if_renamed(p_ticket uuid, p_label text)` | yes | pinned | owner only | none |
| `is_admin()` | yes | pinned | owner only | auth.uid() |
| `seller_monthly_order_limit(p_seller uuid)` | yes | pinned | owner only | none |

## Paymob webhook trust (curated, not generated)

The HMAC secret is per seller, never shared. The callback URL itself carries the seller id
(`/api/webhooks/paymob/<seller id>`); the handler loads that seller's own sealed Paymob row with
`get_gateway_for_webhook` and verifies the signature with that seller's HMAC secret only. A
callback signed by any other account fails. After the signature, the integration id must be on
the seller's own allowlist, the Paymob order id must match the intention stored at pay time
(0072), and the amount is read from the locked order row, never from the payload.

## Row-level security map

41 policies cover 13 tables directly. 36 tables have RLS enabled; 23 of them have no policy at all (admin_email_code_log, admin_email_codes, admin_security, admin_signin_marks, admins, audit_log, coupon_uses, csp_reports, feedback, google_nonces, google_rotation_marker, help_messages, help_tickets, password_reset_codes, payment_exception_notifications, platform_connections, platform_events, platform_pull, platform_settings, push_subscriptions, rate_limits, schema_migrations, signup_codes): intentionally deny-all, reached only through the service role or security-definer functions. `platform_settings` is read through the whitelist view `platform_settings_public` (0074/0075).
