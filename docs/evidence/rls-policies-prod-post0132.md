# Post-0132 ACL / policy / privilege dump

Dumped 2026-12-03 18:28 EET (after migration 0132, app deploy ~18:04, and the 18:12 live test). Supersedes the 17:47 dump for final privileges.

```
## A. Relations in public (kind, owner, RLS, FORCE RLS)
r|admin_email_code_log|postgres|t|f
r|admin_email_codes|postgres|t|f
r|admin_security|postgres|t|f
r|admins|postgres|t|f
r|audit_log|postgres|t|f
r|coupon_uses|postgres|t|f
r|csp_reports|postgres|t|f
r|customers|postgres|t|f
r|feedback|postgres|t|f
r|google_nonces|postgres|t|f
r|google_rotation_marker|postgres|t|f
r|help_messages|postgres|t|f
r|help_tickets|postgres|t|f
r|leads|postgres|t|f
r|order_items|postgres|t|f
r|order_payments|postgres|t|f
r|order_refunds|postgres|t|f
r|orders|postgres|t|f
r|password_reset_codes|postgres|t|f
r|payment_exception_notifications|postgres|t|f
r|platform_connections|postgres|t|f
r|platform_events|postgres|t|f
r|platform_pull|postgres|t|f
r|platform_requests|postgres|t|f
r|platform_settings|postgres|t|f
r|products|postgres|t|f
r|push_subscriptions|postgres|t|f
r|rate_limits|postgres|t|f
r|schema_migrations|postgres|t|f
r|seller_gateways|postgres|t|f
r|seller_plans|postgres|t|f
r|seller_sources|postgres|t|f
r|sellers|postgres|t|f
r|signup_codes|postgres|t|f
r|store_configs|postgres|t|f
v|platform_settings_public|postgres|f|f
## B. Count
35|35|1
## C. Policies (verbatim)
customers|customers_select_own|SELECT|{authenticated}|(id = auth.uid())|
customers|customers_update_own|UPDATE|{authenticated}|(id = auth.uid())|(id = auth.uid())
leads|leads_active_only|ALL|{authenticated}|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
leads|leads_delete_own|DELETE|{authenticated}|(seller_id = auth.uid())|
leads|leads_select_own|SELECT|{authenticated}|(seller_id = auth.uid())|
order_items|order_items_active_only|ALL|{authenticated}|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
order_items|order_items_delete_own|DELETE|{authenticated}|(EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.seller_id = auth.uid()))))|
order_items|order_items_insert_own|INSERT|{authenticated}||(EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.seller_id = auth.uid()))))
order_items|order_items_select_own|SELECT|{authenticated}|(EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.seller_id = auth.uid()))))|
order_items|order_items_update_own|UPDATE|{authenticated}|(EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.seller_id = auth.uid()))))|(EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.seller_id = auth.uid()))))
order_payments|order_payments_active_only|ALL|{authenticated}|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
order_payments|order_payments_select_own|SELECT|{authenticated}|(seller_id = auth.uid())|
order_refunds|order_refunds_select_own|SELECT|{authenticated}|(EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_refunds.order_id) AND (o.seller_id = auth.uid()))))|
orders|orders_active_only|ALL|{authenticated}|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
orders|orders_delete_own|DELETE|{authenticated}|(seller_id = auth.uid())|
orders|orders_insert_own|INSERT|{authenticated}||((seller_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text)))))
orders|orders_select_own|SELECT|{authenticated}|(seller_id = auth.uid())|
orders|orders_update_own|UPDATE|{authenticated}|(seller_id = auth.uid())|(seller_id = auth.uid())
platform_requests|platform_requests_active_only|ALL|{authenticated}|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
platform_requests|platform_requests_select_own|SELECT|{authenticated}|(seller_id = auth.uid())|
products|products_active_only|ALL|{authenticated}|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
products|products_delete_own|DELETE|{authenticated}|(seller_id = auth.uid())|
products|products_insert_own|INSERT|{authenticated}||((seller_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text)))))
products|products_select_own|SELECT|{authenticated}|(seller_id = auth.uid())|
products|products_update_own|UPDATE|{authenticated}|(seller_id = auth.uid())|(seller_id = auth.uid())
seller_gateways|seller_gateways_active_only|ALL|{authenticated}|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
seller_gateways|seller_gateways_delete_own|DELETE|{authenticated}|(seller_id = auth.uid())|
seller_gateways|seller_gateways_insert_own|INSERT|{authenticated}||((seller_id = auth.uid()) AND (enabled = false) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text)))))
seller_gateways|seller_gateways_select_own|SELECT|{authenticated}|(seller_id = auth.uid())|
seller_gateways|seller_gateways_update_own|UPDATE|{authenticated}|(seller_id = auth.uid())|((seller_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text)))))
seller_plans|seller_plans_select_own|SELECT|{authenticated}|(seller_id = auth.uid())|
seller_sources|seller_sources_active_only|ALL|{authenticated}|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
seller_sources|seller_sources_select_own|SELECT|{authenticated}|(seller_id = auth.uid())|
sellers|sellers_insert_own|INSERT|{authenticated}||((id = auth.uid()) AND (status = 'active'::text))
sellers|sellers_select_own|SELECT|{authenticated}|(id = auth.uid())|
sellers|sellers_update_active_only|UPDATE|{authenticated}|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
sellers|sellers_update_own|UPDATE|{authenticated}|(id = auth.uid())|(id = auth.uid())
store_configs|store_configs_active_only|ALL|{authenticated}|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
store_configs|store_configs_insert_own|INSERT|{authenticated}||((seller_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text)))))
store_configs|store_configs_select_own|SELECT|{authenticated}|(seller_id = auth.uid())|
store_configs|store_configs_update_own|UPDATE|{authenticated}|(seller_id = auth.uid())|((seller_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text)))))
## D. Table ACLs (anon/authenticated)
admin_email_code_log|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
admin_email_codes|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
admin_security|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
admins|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
audit_log|{postgres=arwdDxtm/postgres,service_role=arxtm/postgres}
coupon_uses|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
csp_reports|{postgres=arwdDxtm/postgres,service_role=arxtm/postgres}
customers|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres}
feedback|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
google_nonces|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
google_rotation_marker|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
help_messages|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
help_tickets|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
leads|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=rd/postgres}
order_items|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=arwd/postgres}
order_payments|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres}
order_refunds|{postgres=arwdDxtm/postgres,service_role=xtm/postgres,authenticated=r/postgres}
orders|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=rd/postgres}
password_reset_codes|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
payment_exception_notifications|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
platform_connections|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
platform_events|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
platform_pull|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
platform_requests|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres,authenticated=r/postgres}
platform_settings|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
platform_settings_public|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres,anon=r/postgres,authenticated=r/postgres}
products|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres,authenticated=rd/postgres}
push_subscriptions|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
rate_limits|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
schema_migrations|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
seller_gateways|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=d/postgres}
seller_plans|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres,authenticated=r/postgres}
seller_sources|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres,authenticated=r/postgres}
sellers|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres}
signup_codes|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
store_configs|{postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres,authenticated=r/postgres}
## E. Column-level grants to anon/authenticated
customers|authenticated|SELECT|created_at,email,id,name,phone
customers|authenticated|UPDATE|name,phone
leads|authenticated|SELECT|created_at,id,items_count,name,phone,phone_key,seller_id,total
order_items|authenticated|INSERT|id,name,order_id,position,price,quantity
order_items|authenticated|SELECT|id,name,order_id,position,price,quantity
order_items|authenticated|UPDATE|id,name,order_id,position,price,quantity
order_payments|authenticated|SELECT|amount_cents,created_at,gateway,id,integration_id,order_id,outcome,paymob_order_id,provider_txn,review_state,reviewed_at,seller_id
order_refunds|authenticated|SELECT|amount,created_at,created_by,method,order_id,reason,state,updated_at
orders|authenticated|INSERT|channel,customer_address,customer_name,customer_phone,delivery_status,notes,payment_method,payment_status,seller_id,total
orders|authenticated|SELECT|channel,coupon_code,created_at,customer_address,customer_name,customer_phone,customer_user_id,delivery_status,discount,governorate,id,idempotency_fingerprint,idempotency_key,notes,payment_method,payment_status,paymob_order_id,public_id,replacement_of,replacement_reason,review_status,seller_id,shipping_fee,source,status,total,updated_at
orders|authenticated|UPDATE|channel,customer_address,customer_name,customer_phone,delivery_status,notes,payment_method,payment_status,status,updated_at
platform_requests|authenticated|SELECT|created_at,id,name,seller_id
platform_settings_public|anon|SELECT|key,value
platform_settings_public|authenticated|SELECT|key,value
products|authenticated|INSERT|active,name,price,seller_id
products|authenticated|SELECT|active,created_at,id,name,price,seller_id
products|authenticated|UPDATE|active,name,price
seller_gateways|authenticated|INSERT|enabled,fields,gateway,mode,sealed,seller_id
seller_gateways|authenticated|SELECT|enabled,fields,gateway,mode,seller_id,updated_at
seller_gateways|authenticated|UPDATE|fields,mode,sealed
seller_plans|authenticated|SELECT|expires_at,monthly_limit,note,seller_id,starts_at,updated_at
seller_sources|authenticated|SELECT|created_at,done,platform,seller_id,skipped,step,updated_at
sellers|authenticated|INSERT|currency,email,id,owner_name,phone,show_contact_on_tracking,store_name,whatsapp
sellers|authenticated|SELECT|created_at,currency,email,id,owner_name,phone,show_contact_on_tracking,status,store_name,store_open,store_slug,updated_at,whatsapp
sellers|authenticated|UPDATE|currency,owner_name,phone,show_contact_on_tracking,store_name,updated_at,whatsapp
store_configs|authenticated|INSERT|config,seller_id
store_configs|authenticated|SELECT|config,seller_id,updated_at
store_configs|authenticated|UPDATE|config
## F. Functions (secdef, owner, ACL, search_path config)
account_exists_by_email|p_email text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, auth, pg_temp"}
admin_access||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_audit_log|p_limit integer|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_create_replacement|p_code text, p_reason text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_drop_push_subscription|p_endpoint text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_email_verified||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_get_settings||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_issue_email_code|p_hash text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_list_feedback||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_list_sellers||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_lookup_order|p_code text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_payment_exceptions||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_review_payment_exception|p_id uuid, p_state text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_revoke_seller_plan|p_seller uuid|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_save_push_subscription|p_endpoint text, p_p256dh text, p_auth text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_session_id||f|postgres||{"search_path=public, pg_temp"}
admin_set_feedback_state|p_id uuid, p_action text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_set_seller_plan|p_seller uuid, p_monthly_limit integer, p_expires_at timestamp with time zone, p_note text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_set_seller_status|p_seller_id uuid, p_status text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_stats||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_totp_enrolled||t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
admin_totp_required||t|postgres|{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
admin_update_settings|p_settings jsonb|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
admin_verify_email_code|p_hash text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
advance_platform_pull_cursor|p_seller uuid, p_platform text, p_id bigint|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
anonymize_customer|p_user uuid|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
assert_admin_aal2||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
audit_auth_signin|p_outcome text, p_identity_hash text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
audit_google_rotation_failed|p_user uuid, p_reason text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
audit_log_purge|p_older_than interval|t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
audit_log_sanitize||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
audit_order_change||t|postgres|{postgres=X/postgres}|{"search_path=pg_catalog, public, pg_temp"}
canonical_email|p_email text|f|postgres||{search_path=pg_catalog}
capture_lead|p_slug text, p_name text, p_phone text, p_lines jsonb|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
check_reset_code|p_user uuid, p_hash text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
check_signup_code|p_user uuid, p_hash text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
claim_failed_payment_exceptions|p_limit integer|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
claim_first_admin|p_user_id uuid|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
claim_google_rotation|p_user uuid|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
complete_google_profile|p_user uuid, p_type text, p_name text, p_phone text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, auth, pg_temp"}
confirmed_user_by_email|p_email text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, auth, pg_temp"}
consume_rate_limit|p_scope text, p_identity_hash text, p_limit integer, p_window_seconds integer|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
create_order|p_order jsonb, p_items jsonb|f|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
customer_orders||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
daily_digest||t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
drop_push_subscription|p_endpoint text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
enforce_unique_email||t|postgres|{postgres=X/postgres}|{"search_path=public, auth, pg_temp"}
finish_google_rotation|p_user uuid, p_token uuid|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
finish_platform_pull|p_seller uuid, p_platform text, p_status text, p_since timestamp with time zone, p_since_id bigint|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
free_plan_limit||t|postgres|{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
free_plan_limit_max||f|postgres||{"search_path=public, pg_temp"}
free_plan_limit_min||f|postgres||{"search_path=public, pg_temp"}
get_gateway_for_webhook|p_seller uuid, p_gateway text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
get_platform_connection|p_token text, p_platform text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
get_platform_pull|p_seller uuid, p_platform text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
get_public_order|p_public_id text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
get_public_store|p_slug text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
get_quote_data|p_slug text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
google_account_state|p_user uuid|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
google_new_nonce|p_nonce text, p_ttl_seconds integer|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
google_rotation_pending|p_user uuid|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
google_use_nonce|p_nonce text, p_user uuid|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
handle_new_user||t|postgres|{postgres=X/postgres}|{"search_path=\"\""}
help_add_message|p_ticket uuid, p_claim text, p_body text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
help_admin_delete|p_ticket uuid|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
help_admin_end|p_ticket uuid, p_text text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
help_admin_mark_read|p_ticket uuid|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
help_admin_note|p_ticket uuid, p_body text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
help_admin_reply|p_ticket uuid, p_body text, p_label text, p_author text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
help_admin_set_status|p_ticket uuid, p_status text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
help_close_ticket|p_ticket uuid, p_claim text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
help_insert_transfer_if_renamed|p_ticket uuid, p_label text|t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
help_list_tickets|p_limit integer|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
help_open_ticket|p_name text, p_phone text, p_topic text, p_body text, p_user uuid, p_seller uuid|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
help_staff_reply|p_ticket uuid, p_label text, p_body text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
help_sweep||t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
help_ticket_thread|p_ticket uuid, p_claim text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
help_touch_ticket||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
help_visitor_delete|p_ticket uuid, p_claim text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
ingest_platform_order|p_token text, p_platform text, p_external_id text, p_customer jsonb, p_items jsonb, p_shipping numeric, p_discount numeric|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
is_admin||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
issue_reset_code|p_user uuid, p_hash text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
issue_signup_code|p_user uuid, p_hash text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
jwt_role||f|postgres||{"search_path=public, pg_temp"}
list_due_platform_pulls||t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
list_open_products|p_q text, p_limit integer|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
list_open_stores|p_limit integer|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
list_pending_google_rotations|p_older_than_minutes integer|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
list_pending_payment_exceptions|p_limit integer|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
list_platform_connections||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
list_platform_pull||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
list_push_subscriptions||t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
mark_google_link_rotation||t|postgres|{postgres=X/postgres}|{"search_path=public, auth, pg_temp"}
mark_payment_exception_alert|p_id uuid, p_email boolean, p_push boolean|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
mask_customer_name|p_name text|f|postgres||{search_path=pg_catalog}
max_order_total||f|postgres||{"search_path=public, pg_temp"}
my_plan||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
one_profile_guard||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
order_items_final_guard||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
order_items_lock_pending||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
order_refunds_guard||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
order_refunds_no_delete||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_before_delete_quota||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_before_insert||t|postgres|{postgres=X/postgres}|{"search_path=public, extensions, pg_temp"}
orders_before_reopen||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_delete_final_guard||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_guard_review||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_insert_normalize||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_paid_cancel_audit||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_payment_status_guard||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_payment_transition_audit||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_payment_transition_guard||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_protect_public_id||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_refund_record||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
orders_total_refund_lock||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
platform_settings_direct_audit||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
prepare_gateway_checkout|p_public_id text, p_gateway text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
prepare_signup_email|p_email text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, auth, pg_temp"}
prevent_audit_mutation||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
products_limit||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
purge_platform_events||t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
purge_platform_requests||t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
rate_feedback|p_id uuid, p_rating smallint, p_token text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
recalculate_order_total||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
record_csp_report|p_directive text, p_blocked_uri text, p_document_url text, p_disposition text, p_identity_hash text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
record_gateway_intention|p_public_id text, p_paymob_order text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
record_gateway_payment|p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean, p_paymob_order text, p_integration text, p_currency text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
record_payment_exception_attempt|p_txn text, p_sent boolean|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
remove_platform_connection|p_platform text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
request_platform|p_name text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
reserved_store_slug|p text|f|postgres||{"search_path=public, pg_temp"}
review_order|p_order_id uuid, p_decision text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
revoke_user_sessions|p_user uuid|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, auth, pg_temp"}
save_platform_connection|p_seller uuid, p_platform text, p_token text, p_sealed text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
save_platform_pull|p_seller uuid, p_platform text, p_host text, p_sealed text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
save_source_step|p_platform text, p_step integer, p_skipped boolean, p_done boolean|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
seller_gateways_sync_pay_options||t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
seller_gateways_touch||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
seller_is_active||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
seller_is_suspended||t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
seller_mark_refund_state|p_order uuid, p_state text, p_reason text|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
seller_monthly_order_limit|p_seller uuid|t|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
set_gateway_enabled|p_gateway text, p_enabled boolean|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
set_google_rotation|p_user uuid, p_pending boolean|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
set_store|p_slug text, p_open boolean|t|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
store_configs_touch||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
store_reviews|p_slug text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
submit_feedback|p_body text, p_rating smallint, p_kind text, p_name text, p_store_slug text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
submit_feedback_v2|p_body text, p_rating smallint, p_kind text, p_name text, p_store_slug text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
submit_store_order|p_slug text, p_customer jsonb, p_lines jsonb, p_user uuid, p_pricing jsonb, p_idem text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, pg_temp"}
touch_updated_at||f|postgres|{postgres=X/postgres}|{"search_path=public, pg_temp"}
unconfirmed_user_by_email|p_email text|t|postgres|{postgres=X/postgres,service_role=X/postgres}|{"search_path=public, auth, pg_temp"}
update_order_details|p_order_id uuid, p_order jsonb, p_items jsonb|f|postgres|{postgres=X/postgres,authenticated=X/postgres}|{"search_path=public, pg_temp"}
validate_order_items|p_items jsonb|f|postgres||{"search_path=public, pg_temp"}
## G. Default privileges
postgres|-|f|{postgres=X/postgres}
postgres|public|S|{postgres=rwU/postgres}
postgres|public|f|{postgres=X/postgres}
postgres|public|r|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
postgres|storage|S|{postgres=rwU/postgres,anon=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}
postgres|storage|f|{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
postgres|storage|r|{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
supabase_admin|extensions|S|{postgres=r*w*U*/supabase_admin}
supabase_admin|extensions|f|{postgres=X*/supabase_admin}
supabase_admin|extensions|r|{postgres=a*r*w*d*D*x*t*m*/supabase_admin}
supabase_admin|graphql|S|{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}
supabase_admin|graphql|f|{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}
supabase_admin|graphql|r|{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}
supabase_admin|graphql_public|S|{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}
supabase_admin|graphql_public|f|{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}
supabase_admin|graphql_public|r|{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}
supabase_admin|public|S|{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}
supabase_admin|public|f|{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}
supabase_admin|public|r|{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}
supabase_admin|realtime|S|{postgres=rwU/supabase_admin,dashboard_user=rwU/supabase_admin}
supabase_admin|realtime|f|{postgres=X/supabase_admin,dashboard_user=X/supabase_admin}
supabase_admin|realtime|r|{postgres=a*r*wdDxtm/supabase_admin,dashboard_user=arwdDxtm/supabase_admin}
supabase_auth_admin|auth|S|{postgres=rwU/supabase_auth_admin,dashboard_user=rwU/supabase_auth_admin}
supabase_auth_admin|auth|f|{postgres=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin}
supabase_auth_admin|auth|r|{postgres=arwdDxtm/supabase_auth_admin,dashboard_user=arwdDxtm/supabase_auth_admin}
## H. Sequences
audit_log_id_seq|postgres
admin_email_code_log_id_seq|postgres
csp_reports_id_seq|postgres
```
