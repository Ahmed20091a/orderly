# Production RLS policy definitions — dumped live 2026-12-03 ~17:47 EET

Source: pg_policies + pg_class on the production database (read-only dump).
Every public table has row level security ENABLED (34/34 tables). 41 policies.

```sql
-- table: customers
create policy customers_select_own on customers as PERMISSIVE for SELECT to {authenticated} using ((id = auth.uid()));
-- table: customers
create policy customers_update_own on customers as PERMISSIVE for UPDATE to {authenticated} using ((id = auth.uid())) with check ((id = auth.uid()));
-- table: leads
create policy leads_active_only on leads as RESTRICTIVE for ALL to {authenticated} using (( SELECT seller_is_active() AS seller_is_active)) with check (( SELECT seller_is_active() AS seller_is_active));
-- table: leads
create policy leads_delete_own on leads as PERMISSIVE for DELETE to {authenticated} using ((seller_id = auth.uid()));
-- table: leads
create policy leads_select_own on leads as PERMISSIVE for SELECT to {authenticated} using ((seller_id = auth.uid()));
-- table: order_items
create policy order_items_active_only on order_items as RESTRICTIVE for ALL to {authenticated} using (( SELECT seller_is_active() AS seller_is_active)) with check (( SELECT seller_is_active() AS seller_is_active));
-- table: order_items
create policy order_items_delete_own on order_items as PERMISSIVE for DELETE to {authenticated} using ((EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.seller_id = auth.uid())))));
-- table: order_items
create policy order_items_insert_own on order_items as PERMISSIVE for INSERT to {authenticated} with check ((EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.seller_id = auth.uid())))));
-- table: order_items
create policy order_items_select_own on order_items as PERMISSIVE for SELECT to {authenticated} using ((EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.seller_id = auth.uid())))));
-- table: order_items
create policy order_items_update_own on order_items as PERMISSIVE for UPDATE to {authenticated} using ((EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.seller_id = auth.uid()))))) with check ((EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_items.order_id) AND (o.seller_id = auth.uid())))));
-- table: order_payments
create policy order_payments_active_only on order_payments as RESTRICTIVE for ALL to {authenticated} using (( SELECT seller_is_active() AS seller_is_active)) with check (( SELECT seller_is_active() AS seller_is_active));
-- table: order_payments
create policy order_payments_select_own on order_payments as PERMISSIVE for SELECT to {authenticated} using ((seller_id = auth.uid()));
-- table: order_refunds
create policy order_refunds_select_own on order_refunds as PERMISSIVE for SELECT to {authenticated} using ((EXISTS ( SELECT 1
   FROM orders o
  WHERE ((o.id = order_refunds.order_id) AND (o.seller_id = auth.uid())))));
-- table: orders
create policy orders_active_only on orders as RESTRICTIVE for ALL to {authenticated} using (( SELECT seller_is_active() AS seller_is_active)) with check (( SELECT seller_is_active() AS seller_is_active));
-- table: orders
create policy orders_delete_own on orders as PERMISSIVE for DELETE to {authenticated} using ((seller_id = auth.uid()));
-- table: orders
create policy orders_insert_own on orders as PERMISSIVE for INSERT to {authenticated} with check (((seller_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text))))));
-- table: orders
create policy orders_select_own on orders as PERMISSIVE for SELECT to {authenticated} using ((seller_id = auth.uid()));
-- table: orders
create policy orders_update_own on orders as PERMISSIVE for UPDATE to {authenticated} using ((seller_id = auth.uid())) with check ((seller_id = auth.uid()));
-- table: platform_requests
create policy platform_requests_active_only on platform_requests as RESTRICTIVE for ALL to {authenticated} using (( SELECT seller_is_active() AS seller_is_active)) with check (( SELECT seller_is_active() AS seller_is_active));
-- table: platform_requests
create policy platform_requests_select_own on platform_requests as PERMISSIVE for SELECT to {authenticated} using ((seller_id = auth.uid()));
-- table: products
create policy products_active_only on products as RESTRICTIVE for ALL to {authenticated} using (( SELECT seller_is_active() AS seller_is_active)) with check (( SELECT seller_is_active() AS seller_is_active));
-- table: products
create policy products_delete_own on products as PERMISSIVE for DELETE to {authenticated} using ((seller_id = auth.uid()));
-- table: products
create policy products_insert_own on products as PERMISSIVE for INSERT to {authenticated} with check (((seller_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text))))));
-- table: products
create policy products_select_own on products as PERMISSIVE for SELECT to {authenticated} using ((seller_id = auth.uid()));
-- table: products
create policy products_update_own on products as PERMISSIVE for UPDATE to {authenticated} using ((seller_id = auth.uid())) with check ((seller_id = auth.uid()));
-- table: seller_gateways
create policy seller_gateways_active_only on seller_gateways as RESTRICTIVE for ALL to {authenticated} using (( SELECT seller_is_active() AS seller_is_active)) with check (( SELECT seller_is_active() AS seller_is_active));
-- table: seller_gateways
create policy seller_gateways_delete_own on seller_gateways as PERMISSIVE for DELETE to {authenticated} using ((seller_id = auth.uid()));
-- table: seller_gateways
create policy seller_gateways_insert_own on seller_gateways as PERMISSIVE for INSERT to {authenticated} with check (((seller_id = auth.uid()) AND (enabled = false) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text))))));
-- table: seller_gateways
create policy seller_gateways_select_own on seller_gateways as PERMISSIVE for SELECT to {authenticated} using ((seller_id = auth.uid()));
-- table: seller_gateways
create policy seller_gateways_update_own on seller_gateways as PERMISSIVE for UPDATE to {authenticated} using ((seller_id = auth.uid())) with check (((seller_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text))))));
-- table: seller_plans
create policy seller_plans_select_own on seller_plans as PERMISSIVE for SELECT to {authenticated} using ((seller_id = auth.uid()));
-- table: seller_sources
create policy seller_sources_active_only on seller_sources as RESTRICTIVE for ALL to {authenticated} using (( SELECT seller_is_active() AS seller_is_active)) with check (( SELECT seller_is_active() AS seller_is_active));
-- table: seller_sources
create policy seller_sources_select_own on seller_sources as PERMISSIVE for SELECT to {authenticated} using ((seller_id = auth.uid()));
-- table: sellers
create policy sellers_insert_own on sellers as PERMISSIVE for INSERT to {authenticated} with check (((id = auth.uid()) AND (status = 'active'::text)));
-- table: sellers
create policy sellers_select_own on sellers as PERMISSIVE for SELECT to {authenticated} using ((id = auth.uid()));
-- table: sellers
create policy sellers_update_active_only on sellers as RESTRICTIVE for UPDATE to {authenticated} using (( SELECT seller_is_active() AS seller_is_active)) with check (( SELECT seller_is_active() AS seller_is_active));
-- table: sellers
create policy sellers_update_own on sellers as PERMISSIVE for UPDATE to {authenticated} using ((id = auth.uid())) with check ((id = auth.uid()));
-- table: store_configs
create policy store_configs_active_only on store_configs as RESTRICTIVE for ALL to {authenticated} using (( SELECT seller_is_active() AS seller_is_active)) with check (( SELECT seller_is_active() AS seller_is_active));
-- table: store_configs
create policy store_configs_insert_own on store_configs as PERMISSIVE for INSERT to {authenticated} with check (((seller_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text))))));
-- table: store_configs
create policy store_configs_select_own on store_configs as PERMISSIVE for SELECT to {authenticated} using ((seller_id = auth.uid()));
-- table: store_configs
create policy store_configs_update_own on store_configs as PERMISSIVE for UPDATE to {authenticated} using ((seller_id = auth.uid())) with check (((seller_id = auth.uid()) AND (EXISTS ( SELECT 1
   FROM sellers s
  WHERE ((s.id = auth.uid()) AND (s.status = 'active'::text))))));
```

## Table-level privileges (pg_class.relacl, verbatim)

Letters: a=insert r=select w=update d=delete D=truncate x=references t=trigger.

```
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
```

## Column-level privileges (where the table grant is column-scoped)

Example: seller_gateways lets a seller select/insert/update every column EXCEPT sealed —
the encrypted key blob can be written but never read back through the API.

```
admin_email_code_log|service_role:INSERT(created_at) service_role:INSERT(id) service_role:INSERT(user_id) service_role:REFERENCES(created_at) service_role:REFERENCES(id) service_role:REFERENCES(user_id) service_role:SELECT(created_at) service_role:SELECT(id) service_role:SELECT(user_id) service_role:UPDATE(created_at) service_role:UPDATE(id) service_role:UPDATE(user_id)
admin_email_codes|service_role:INSERT(attempts) service_role:INSERT(code_hash) service_role:INSERT(created_at) service_role:INSERT(expires_at) service_role:INSERT(session_id) service_role:INSERT(user_id) service_role:INSERT(verified_at) service_role:REFERENCES(attempts) service_role:REFERENCES(code_hash) service_role:REFERENCES(created_at) service_role:REFERENCES(expires_at) service_role:REFERENCES(session_id) service_role:REFERENCES(user_id) service_role:REFERENCES(verified_at) service_role:SELECT(attempts) service_role:SELECT(code_hash) service_role:SELECT(created_at) service_role:SELECT(expires_at) service_role:SELECT(session_id) service_role:SELECT(user_id) service_role:SELECT(verified_at) service_role:UPDATE(attempts) service_role:UPDATE(code_hash) service_role:UPDATE(created_at) service_role:UPDATE(expires_at) service_role:UPDATE(session_id) service_role:UPDATE(user_id) service_role:UPDATE(verified_at)
admin_security|service_role:REFERENCES(id) service_role:REFERENCES(require_totp) service_role:REFERENCES(updated_at)
admins|service_role:INSERT(created_at) service_role:INSERT(is_bootstrap) service_role:INSERT(note) service_role:INSERT(user_id) service_role:REFERENCES(created_at) service_role:REFERENCES(is_bootstrap) service_role:REFERENCES(note) service_role:REFERENCES(user_id) service_role:SELECT(created_at) service_role:SELECT(is_bootstrap) service_role:SELECT(note) service_role:SELECT(user_id) service_role:UPDATE(created_at) service_role:UPDATE(is_bootstrap) service_role:UPDATE(note) service_role:UPDATE(user_id)
audit_log|service_role:INSERT(action) service_role:INSERT(actor_email) service_role:INSERT(actor_id) service_role:INSERT(created_at) service_role:INSERT(details) service_role:INSERT(id) service_role:INSERT(target_id) service_role:INSERT(target_type) service_role:REFERENCES(action) service_role:REFERENCES(actor_email) service_role:REFERENCES(actor_id) service_role:REFERENCES(created_at) service_role:REFERENCES(details) service_role:REFERENCES(id) service_role:REFERENCES(target_id) service_role:REFERENCES(target_type) service_role:SELECT(action) service_role:SELECT(actor_email) service_role:SELECT(actor_id) service_role:SELECT(created_at) service_role:SELECT(details) service_role:SELECT(id) service_role:SELECT(target_id) service_role:SELECT(target_type)
coupon_uses|service_role:REFERENCES(code) service_role:REFERENCES(created_at) service_role:REFERENCES(id) service_role:REFERENCES(order_id) service_role:REFERENCES(phone_key) service_role:REFERENCES(seller_id)
csp_reports|service_role:INSERT(blocked_uri) service_role:INSERT(directive) service_role:INSERT(disposition) service_role:INSERT(document_url) service_role:INSERT(id) service_role:INSERT(identity_hash) service_role:INSERT(received_at) service_role:REFERENCES(blocked_uri) service_role:REFERENCES(directive) service_role:REFERENCES(disposition) service_role:REFERENCES(document_url) service_role:REFERENCES(id) service_role:REFERENCES(identity_hash) service_role:REFERENCES(received_at) service_role:SELECT(blocked_uri) service_role:SELECT(directive) service_role:SELECT(disposition) service_role:SELECT(document_url) service_role:SELECT(id) service_role:SELECT(identity_hash) service_role:SELECT(received_at)
customers|authenticated:SELECT(created_at) authenticated:SELECT(email) authenticated:SELECT(id) authenticated:SELECT(name) authenticated:SELECT(phone) authenticated:UPDATE(name) authenticated:UPDATE(phone) service_role:INSERT(created_at) service_role:INSERT(email) service_role:INSERT(id) service_role:INSERT(name) service_role:INSERT(phone) service_role:REFERENCES(created_at) service_role:REFERENCES(email) service_role:REFERENCES(id) service_role:REFERENCES(name) service_role:REFERENCES(phone) service_role:SELECT(created_at) service_role:SELECT(email) service_role:SELECT(id) service_role:SELECT(name) service_role:SELECT(phone) service_role:UPDATE(created_at) service_role:UPDATE(email) service_role:UPDATE(id) service_role:UPDATE(name) service_role:UPDATE(phone)
feedback|service_role:REFERENCES(archived_at) service_role:REFERENCES(body) service_role:REFERENCES(created_at) service_role:REFERENCES(id) service_role:REFERENCES(kind) service_role:REFERENCES(name) service_role:REFERENCES(rating) service_role:REFERENCES(rating_token_expires_at) service_role:REFERENCES(rating_token_hash) service_role:REFERENCES(read_at) service_role:REFERENCES(store_slug)
google_nonces|service_role:REFERENCES(expires_at) service_role:REFERENCES(nonce) service_role:REFERENCES(user_id)
google_rotation_marker|service_role:REFERENCES(claim_token) service_role:REFERENCES(claimed_at) service_role:REFERENCES(marked_at) service_role:REFERENCES(user_id)
help_messages|service_role:INSERT(author) service_role:INSERT(author_label) service_role:INSERT(body) service_role:INSERT(created_at) service_role:INSERT(id) service_role:INSERT(ticket_id) service_role:REFERENCES(author) service_role:REFERENCES(author_label) service_role:REFERENCES(body) service_role:REFERENCES(created_at) service_role:REFERENCES(id) service_role:REFERENCES(ticket_id) service_role:SELECT(author) service_role:SELECT(author_label) service_role:SELECT(body) service_role:SELECT(created_at) service_role:SELECT(id) service_role:SELECT(ticket_id) service_role:UPDATE(author) service_role:UPDATE(author_label) service_role:UPDATE(body) service_role:UPDATE(created_at) service_role:UPDATE(id) service_role:UPDATE(ticket_id)
help_tickets|service_role:INSERT(claim_secret) service_role:INSERT(created_at) service_role:INSERT(id) service_role:INSERT(last_message_at) service_role:INSERT(name) service_role:INSERT(phone) service_role:INSERT(seller_id) service_role:INSERT(status) service_role:INSERT(topic) service_role:INSERT(unread_for_admin) service_role:INSERT(updated_at) service_role:INSERT(user_id) service_role:REFERENCES(claim_secret) service_role:REFERENCES(created_at) service_role:REFERENCES(id) service_role:REFERENCES(last_message_at) service_role:REFERENCES(name) service_role:REFERENCES(phone) service_role:REFERENCES(seller_id) service_role:REFERENCES(status) service_role:REFERENCES(topic) service_role:REFERENCES(unread_for_admin) service_role:REFERENCES(updated_at) service_role:REFERENCES(user_id) service_role:SELECT(claim_secret) service_role:SELECT(created_at) service_role:SELECT(id) service_role:SELECT(last_message_at) service_role:SELECT(name) service_role:SELECT(phone) service_role:SELECT(seller_id) service_role:SELECT(status) service_role:SELECT(topic) service_role:SELECT(unread_for_admin) service_role:SELECT(updated_at) service_role:SELECT(user_id) service_role:UPDATE(claim_secret) service_role:UPDATE(created_at) service_role:UPDATE(id) service_role:UPDATE(last_message_at) service_role:UPDATE(name) service_role:UPDATE(phone) service_role:UPDATE(seller_id) service_role:UPDATE(status) service_role:UPDATE(topic) service_role:UPDATE(unread_for_admin) service_role:UPDATE(updated_at) service_role:UPDATE(user_id)
leads|authenticated:SELECT(created_at) authenticated:SELECT(id) authenticated:SELECT(items_count) authenticated:SELECT(name) authenticated:SELECT(phone) authenticated:SELECT(phone_key) authenticated:SELECT(seller_id) authenticated:SELECT(total) service_role:INSERT(created_at) service_role:INSERT(id) service_role:INSERT(items_count) service_role:INSERT(name) service_role:INSERT(phone) service_role:INSERT(phone_key) service_role:INSERT(seller_id) service_role:INSERT(total) service_role:REFERENCES(created_at) service_role:REFERENCES(id) service_role:REFERENCES(items_count) service_role:REFERENCES(name) service_role:REFERENCES(phone) service_role:REFERENCES(phone_key) service_role:REFERENCES(seller_id) service_role:REFERENCES(total) service_role:SELECT(created_at) service_role:SELECT(id) service_role:SELECT(items_count) service_role:SELECT(name) service_role:SELECT(phone) service_role:SELECT(phone_key) service_role:SELECT(seller_id) service_role:SELECT(total) service_role:UPDATE(created_at) service_role:UPDATE(id) service_role:UPDATE(items_count) service_role:UPDATE(name) service_role:UPDATE(phone) service_role:UPDATE(phone_key) service_role:UPDATE(seller_id) service_role:UPDATE(total)
order_items|authenticated:INSERT(id) authenticated:INSERT(name) authenticated:INSERT(order_id) authenticated:INSERT(position) authenticated:INSERT(price) authenticated:INSERT(quantity) authenticated:SELECT(id) authenticated:SELECT(name) authenticated:SELECT(order_id) authenticated:SELECT(position) authenticated:SELECT(price) authenticated:SELECT(quantity) authenticated:UPDATE(id) authenticated:UPDATE(name) authenticated:UPDATE(order_id) authenticated:UPDATE(position) authenticated:UPDATE(price) authenticated:UPDATE(quantity) service_role:INSERT(id) service_role:INSERT(name) service_role:INSERT(order_id) service_role:INSERT(position) service_role:INSERT(price) service_role:INSERT(quantity) service_role:REFERENCES(id) service_role:REFERENCES(name) service_role:REFERENCES(order_id) service_role:REFERENCES(position) service_role:REFERENCES(price) service_role:REFERENCES(quantity) service_role:SELECT(id) service_role:SELECT(name) service_role:SELECT(order_id) service_role:SELECT(position) service_role:SELECT(price) service_role:SELECT(quantity) service_role:UPDATE(id) service_role:UPDATE(name) service_role:UPDATE(order_id) service_role:UPDATE(position) service_role:UPDATE(price) service_role:UPDATE(quantity)
order_payments|authenticated:SELECT(amount_cents) authenticated:SELECT(created_at) authenticated:SELECT(gateway) authenticated:SELECT(id) authenticated:SELECT(integration_id) authenticated:SELECT(order_id) authenticated:SELECT(outcome) authenticated:SELECT(paymob_order_id) authenticated:SELECT(provider_txn) authenticated:SELECT(review_state) authenticated:SELECT(reviewed_at) authenticated:SELECT(seller_id) service_role:INSERT(amount_cents) service_role:INSERT(created_at) service_role:INSERT(gateway) service_role:INSERT(id) service_role:INSERT(integration_id) service_role:INSERT(order_id) service_role:INSERT(outcome) service_role:INSERT(paymob_order_id) service_role:INSERT(provider_txn) service_role:INSERT(review_state) service_role:INSERT(reviewed_at) service_role:INSERT(seller_id) service_role:REFERENCES(amount_cents) service_role:REFERENCES(created_at) service_role:REFERENCES(gateway) service_role:REFERENCES(id) service_role:REFERENCES(integration_id) service_role:REFERENCES(order_id) service_role:REFERENCES(outcome) service_role:REFERENCES(paymob_order_id) service_role:REFERENCES(provider_txn) service_role:REFERENCES(review_state) service_role:REFERENCES(reviewed_at) service_role:REFERENCES(seller_id) service_role:SELECT(amount_cents) service_role:SELECT(created_at) service_role:SELECT(gateway) service_role:SELECT(id) service_role:SELECT(integration_id) service_role:SELECT(order_id) service_role:SELECT(outcome) service_role:SELECT(paymob_order_id) service_role:SELECT(provider_txn) service_role:SELECT(review_state) service_role:SELECT(reviewed_at) service_role:SELECT(seller_id) service_role:UPDATE(amount_cents) service_role:UPDATE(created_at) service_role:UPDATE(gateway) service_role:UPDATE(id) service_role:UPDATE(integration_id) service_role:UPDATE(order_id) service_role:UPDATE(outcome) service_role:UPDATE(paymob_order_id) service_role:UPDATE(provider_txn) service_role:UPDATE(review_state) service_role:UPDATE(reviewed_at) service_role:UPDATE(seller_id)
order_refunds|authenticated:SELECT(amount) authenticated:SELECT(created_at) authenticated:SELECT(created_by) authenticated:SELECT(method) authenticated:SELECT(order_id) authenticated:SELECT(reason) authenticated:SELECT(state) authenticated:SELECT(updated_at) service_role:REFERENCES(amount) service_role:REFERENCES(created_at) service_role:REFERENCES(created_by) service_role:REFERENCES(method) service_role:REFERENCES(order_id) service_role:REFERENCES(reason) service_role:REFERENCES(state) service_role:REFERENCES(updated_at)
orders|authenticated:INSERT(channel) authenticated:INSERT(customer_address) authenticated:INSERT(customer_name) authenticated:INSERT(customer_phone) authenticated:INSERT(delivery_status) authenticated:INSERT(notes) authenticated:INSERT(payment_method) authenticated:INSERT(payment_status) authenticated:INSERT(seller_id) authenticated:INSERT(total) authenticated:SELECT(channel) authenticated:SELECT(coupon_code) authenticated:SELECT(created_at) authenticated:SELECT(customer_address) authenticated:SELECT(customer_name) authenticated:SELECT(customer_phone) authenticated:SELECT(customer_user_id) authenticated:SELECT(delivery_status) authenticated:SELECT(discount) authenticated:SELECT(governorate) authenticated:SELECT(id) authenticated:SELECT(idempotency_fingerprint) authenticated:SELECT(idempotency_key) authenticated:SELECT(notes) authenticated:SELECT(payment_method) authenticated:SELECT(payment_status) authenticated:SELECT(paymob_order_id) authenticated:SELECT(public_id) authenticated:SELECT(replacement_of) authenticated:SELECT(replacement_reason) authenticated:SELECT(review_status) authenticated:SELECT(seller_id) authenticated:SELECT(shipping_fee) authenticated:SELECT(source) authenticated:SELECT(status) authenticated:SELECT(total) authenticated:SELECT(updated_at) authenticated:UPDATE(channel) authenticated:UPDATE(customer_address) authenticated:UPDATE(customer_name) authenticated:UPDATE(customer_phone) authenticated:UPDATE(delivery_status) authenticated:UPDATE(notes) authenticated:UPDATE(payment_method) authenticated:UPDATE(payment_status) authenticated:UPDATE(status) authenticated:UPDATE(updated_at) service_role:INSERT(channel) service_role:INSERT(coupon_code) service_role:INSERT(created_at) service_role:INSERT(customer_address) service_role:INSERT(customer_name) service_role:INSERT(customer_phone) service_role:INSERT(customer_user_id) service_role:INSERT(delivery_status) service_role:INSERT(discount) service_role:INSERT(governorate) service_role:INSERT(id) service_role:INSERT(idempotency_fingerprint) service_role:INSERT(idempotency_key) service_role:INSERT(notes) service_role:INSERT(payment_method) service_role:INSERT(payment_status) service_role:INSERT(paymob_order_id) service_role:INSERT(public_id) service_role:INSERT(replacement_of) service_role:INSERT(replacement_reason) service_role:INSERT(review_status) service_role:INSERT(seller_id) service_role:INSERT(shipping_fee) service_role:INSERT(source) service_role:INSERT(status) service_role:INSERT(total) service_role:INSERT(updated_at) service_role:REFERENCES(channel) service_role:REFERENCES(coupon_code) service_role:REFERENCES(created_at) service_role:REFERENCES(customer_address) service_role:REFERENCES(customer_name) service_role:REFERENCES(customer_phone) service_role:REFERENCES(customer_user_id) service_role:REFERENCES(delivery_status) service_role:REFERENCES(discount) service_role:REFERENCES(governorate) service_role:REFERENCES(id) service_role:REFERENCES(idempotency_fingerprint) service_role:REFERENCES(idempotency_key) service_role:REFERENCES(notes) service_role:REFERENCES(payment_method) service_role:REFERENCES(payment_status) service_role:REFERENCES(paymob_order_id) service_role:REFERENCES(public_id) service_role:REFERENCES(replacement_of) service_role:REFERENCES(replacement_reason) service_role:REFERENCES(review_status) service_role:REFERENCES(seller_id) service_role:REFERENCES(shipping_fee) service_role:REFERENCES(source) service_role:REFERENCES(status) service_role:REFERENCES(total) service_role:REFERENCES(updated_at) service_role:SELECT(channel) service_role:SELECT(coupon_code) service_role:SELECT(created_at) service_role:SELECT(customer_address) service_role:SELECT(customer_name) service_role:SELECT(customer_phone) service_role:SELECT(customer_user_id) service_role:SELECT(delivery_status) service_role:SELECT(discount) service_role:SELECT(governorate) service_role:SELECT(id) service_role:SELECT(idempotency_fingerprint) service_role:SELECT(idempotency_key) service_role:SELECT(notes) service_role:SELECT(payment_method) service_role:SELECT(payment_status) service_role:SELECT(paymob_order_id) service_role:SELECT(public_id) service_role:SELECT(replacement_of) service_role:SELECT(replacement_reason) service_role:SELECT(review_status) service_role:SELECT(seller_id) service_role:SELECT(shipping_fee) service_role:SELECT(source) service_role:SELECT(status) service_role:SELECT(total) service_role:SELECT(updated_at) service_role:UPDATE(channel) service_role:UPDATE(coupon_code) service_role:UPDATE(created_at) service_role:UPDATE(customer_address) service_role:UPDATE(customer_name) service_role:UPDATE(customer_phone) service_role:UPDATE(customer_user_id) service_role:UPDATE(delivery_status) service_role:UPDATE(discount) service_role:UPDATE(governorate) service_role:UPDATE(id) service_role:UPDATE(idempotency_fingerprint) service_role:UPDATE(idempotency_key) service_role:UPDATE(notes) service_role:UPDATE(payment_method) service_role:UPDATE(payment_status) service_role:UPDATE(paymob_order_id) service_role:UPDATE(public_id) service_role:UPDATE(replacement_of) service_role:UPDATE(replacement_reason) service_role:UPDATE(review_status) service_role:UPDATE(seller_id) service_role:UPDATE(shipping_fee) service_role:UPDATE(source) service_role:UPDATE(status) service_role:UPDATE(total) service_role:UPDATE(updated_at)
password_reset_codes|service_role:INSERT(attempts) service_role:INSERT(code_hash) service_role:INSERT(expires_at) service_role:INSERT(last_sent_at) service_role:INSERT(user_id) service_role:REFERENCES(attempts) service_role:REFERENCES(code_hash) service_role:REFERENCES(expires_at) service_role:REFERENCES(last_sent_at) service_role:REFERENCES(user_id) service_role:SELECT(attempts) service_role:SELECT(code_hash) service_role:SELECT(expires_at) service_role:SELECT(last_sent_at) service_role:SELECT(user_id) service_role:UPDATE(attempts) service_role:UPDATE(code_hash) service_role:UPDATE(expires_at) service_role:UPDATE(last_sent_at) service_role:UPDATE(user_id)
payment_exception_notifications|service_role:REFERENCES(alert_attempts) service_role:REFERENCES(alert_email_at) service_role:REFERENCES(alert_exhausted_at) service_role:REFERENCES(alert_next_attempt_at) service_role:REFERENCES(alert_push_at) service_role:REFERENCES(alerted_at) service_role:REFERENCES(amount_cents) service_role:REFERENCES(attempts) service_role:REFERENCES(created_at) service_role:REFERENCES(id) service_role:REFERENCES(next_attempt_at) service_role:REFERENCES(outcome) service_role:REFERENCES(payment_id) service_role:REFERENCES(provider_txn) service_role:REFERENCES(seller_id) service_role:REFERENCES(sent_at) service_role:REFERENCES(status)
platform_connections|service_role:REFERENCES(created_at) service_role:REFERENCES(enabled) service_role:REFERENCES(last_event_at) service_role:REFERENCES(platform) service_role:REFERENCES(sealed) service_role:REFERENCES(seller_id) service_role:REFERENCES(token)
platform_events|service_role:REFERENCES(created_at) service_role:REFERENCES(external_id) service_role:REFERENCES(order_id) service_role:REFERENCES(platform) service_role:REFERENCES(seller_id)
platform_pull|service_role:REFERENCES(created_at) service_role:REFERENCES(host) service_role:REFERENCES(last_status) service_role:REFERENCES(last_sync_at) service_role:REFERENCES(platform) service_role:REFERENCES(sealed) service_role:REFERENCES(seller_id) service_role:REFERENCES(since) service_role:REFERENCES(since_id)
platform_requests|authenticated:SELECT(created_at) authenticated:SELECT(id) authenticated:SELECT(name) authenticated:SELECT(seller_id) service_role:REFERENCES(created_at) service_role:REFERENCES(id) service_role:REFERENCES(name) service_role:REFERENCES(seller_id)
platform_settings|service_role:INSERT(key) service_role:INSERT(updated_at) service_role:INSERT(value) service_role:REFERENCES(key) service_role:REFERENCES(updated_at) service_role:REFERENCES(value) service_role:SELECT(key) service_role:SELECT(updated_at) service_role:SELECT(value) service_role:UPDATE(key) service_role:UPDATE(updated_at) service_role:UPDATE(value)
platform_settings_public|anon:SELECT(key) anon:SELECT(value) authenticated:SELECT(key) authenticated:SELECT(value) service_role:REFERENCES(key) service_role:REFERENCES(value)
products|authenticated:INSERT(active) authenticated:INSERT(name) authenticated:INSERT(price) authenticated:INSERT(seller_id) authenticated:SELECT(active) authenticated:SELECT(created_at) authenticated:SELECT(id) authenticated:SELECT(name) authenticated:SELECT(price) authenticated:SELECT(seller_id) authenticated:UPDATE(active) authenticated:UPDATE(name) authenticated:UPDATE(price) service_role:REFERENCES(active) service_role:REFERENCES(created_at) service_role:REFERENCES(id) service_role:REFERENCES(name) service_role:REFERENCES(price) service_role:REFERENCES(seller_id)
push_subscriptions|service_role:REFERENCES(admin_user) service_role:REFERENCES(auth) service_role:REFERENCES(created_at) service_role:REFERENCES(endpoint) service_role:REFERENCES(p256dh)
rate_limits|service_role:INSERT(identity_hash) service_role:INSERT(request_count) service_role:INSERT(scope) service_role:INSERT(window_started_at) service_role:REFERENCES(identity_hash) service_role:REFERENCES(request_count) service_role:REFERENCES(scope) service_role:REFERENCES(window_started_at) service_role:SELECT(identity_hash) service_role:SELECT(request_count) service_role:SELECT(scope) service_role:SELECT(window_started_at) service_role:UPDATE(identity_hash) service_role:UPDATE(request_count) service_role:UPDATE(scope) service_role:UPDATE(window_started_at)
schema_migrations|service_role:REFERENCES(applied_at) service_role:REFERENCES(name) service_role:REFERENCES(version)
seller_gateways|authenticated:INSERT(enabled) authenticated:INSERT(fields) authenticated:INSERT(gateway) authenticated:INSERT(mode) authenticated:INSERT(sealed) authenticated:INSERT(seller_id) authenticated:SELECT(enabled) authenticated:SELECT(fields) authenticated:SELECT(gateway) authenticated:SELECT(mode) authenticated:SELECT(seller_id) authenticated:SELECT(updated_at) authenticated:UPDATE(enabled) authenticated:UPDATE(fields) authenticated:UPDATE(mode) authenticated:UPDATE(sealed) service_role:INSERT(enabled) service_role:INSERT(fields) service_role:INSERT(gateway) service_role:INSERT(mode) service_role:INSERT(sealed) service_role:INSERT(seller_id) service_role:INSERT(updated_at) service_role:REFERENCES(enabled) service_role:REFERENCES(fields) service_role:REFERENCES(gateway) service_role:REFERENCES(mode) service_role:REFERENCES(sealed) service_role:REFERENCES(seller_id) service_role:REFERENCES(updated_at) service_role:SELECT(enabled) service_role:SELECT(fields) service_role:SELECT(gateway) service_role:SELECT(mode) service_role:SELECT(sealed) service_role:SELECT(seller_id) service_role:SELECT(updated_at) service_role:UPDATE(enabled) service_role:UPDATE(fields) service_role:UPDATE(gateway) service_role:UPDATE(mode) service_role:UPDATE(sealed) service_role:UPDATE(seller_id) service_role:UPDATE(updated_at)
seller_plans|authenticated:SELECT(expires_at) authenticated:SELECT(monthly_limit) authenticated:SELECT(note) authenticated:SELECT(seller_id) authenticated:SELECT(starts_at) authenticated:SELECT(updated_at) service_role:REFERENCES(expires_at) service_role:REFERENCES(monthly_limit) service_role:REFERENCES(note) service_role:REFERENCES(seller_id) service_role:REFERENCES(starts_at) service_role:REFERENCES(updated_at)
seller_sources|authenticated:SELECT(created_at) authenticated:SELECT(done) authenticated:SELECT(platform) authenticated:SELECT(seller_id) authenticated:SELECT(skipped) authenticated:SELECT(step) authenticated:SELECT(updated_at) service_role:REFERENCES(created_at) service_role:REFERENCES(done) service_role:REFERENCES(platform) service_role:REFERENCES(seller_id) service_role:REFERENCES(skipped) service_role:REFERENCES(step) service_role:REFERENCES(updated_at)
sellers|authenticated:INSERT(currency) authenticated:INSERT(email) authenticated:INSERT(id) authenticated:INSERT(owner_name) authenticated:INSERT(phone) authenticated:INSERT(show_contact_on_tracking) authenticated:INSERT(store_name) authenticated:INSERT(whatsapp) authenticated:SELECT(created_at) authenticated:SELECT(currency) authenticated:SELECT(email) authenticated:SELECT(id) authenticated:SELECT(owner_name) authenticated:SELECT(phone) authenticated:SELECT(show_contact_on_tracking) authenticated:SELECT(status) authenticated:SELECT(store_name) authenticated:SELECT(store_open) authenticated:SELECT(store_slug) authenticated:SELECT(updated_at) authenticated:SELECT(whatsapp) authenticated:UPDATE(currency) authenticated:UPDATE(owner_name) authenticated:UPDATE(phone) authenticated:UPDATE(show_contact_on_tracking) authenticated:UPDATE(store_name) authenticated:UPDATE(updated_at) authenticated:UPDATE(whatsapp) service_role:INSERT(created_at) service_role:INSERT(currency) service_role:INSERT(email) service_role:INSERT(id) service_role:INSERT(owner_name) service_role:INSERT(phone) service_role:INSERT(show_contact_on_tracking) service_role:INSERT(status) service_role:INSERT(store_name) service_role:INSERT(store_open) service_role:INSERT(store_slug) service_role:INSERT(updated_at) service_role:INSERT(whatsapp) service_role:REFERENCES(created_at) service_role:REFERENCES(currency) service_role:REFERENCES(email) service_role:REFERENCES(id) service_role:REFERENCES(owner_name) service_role:REFERENCES(phone) service_role:REFERENCES(show_contact_on_tracking) service_role:REFERENCES(status) service_role:REFERENCES(store_name) service_role:REFERENCES(store_open) service_role:REFERENCES(store_slug) service_role:REFERENCES(updated_at) service_role:REFERENCES(whatsapp) service_role:SELECT(created_at) service_role:SELECT(currency) service_role:SELECT(email) service_role:SELECT(id) service_role:SELECT(owner_name) service_role:SELECT(phone) service_role:SELECT(show_contact_on_tracking) service_role:SELECT(status) service_role:SELECT(store_name) service_role:SELECT(store_open) service_role:SELECT(store_slug) service_role:SELECT(updated_at) service_role:SELECT(whatsapp) service_role:UPDATE(created_at) service_role:UPDATE(currency) service_role:UPDATE(email) service_role:UPDATE(id) service_role:UPDATE(owner_name) service_role:UPDATE(phone) service_role:UPDATE(show_contact_on_tracking) service_role:UPDATE(status) service_role:UPDATE(store_name) service_role:UPDATE(store_open) service_role:UPDATE(store_slug) service_role:UPDATE(updated_at) service_role:UPDATE(whatsapp)
signup_codes|service_role:INSERT(attempts) service_role:INSERT(code_hash) service_role:INSERT(expires_at) service_role:INSERT(hour_count) service_role:INSERT(hour_start) service_role:INSERT(last_sent_at) service_role:INSERT(user_id) service_role:REFERENCES(attempts) service_role:REFERENCES(code_hash) service_role:REFERENCES(expires_at) service_role:REFERENCES(hour_count) service_role:REFERENCES(hour_start) service_role:REFERENCES(last_sent_at) service_role:REFERENCES(user_id) service_role:SELECT(attempts) service_role:SELECT(code_hash) service_role:SELECT(expires_at) service_role:SELECT(hour_count) service_role:SELECT(hour_start) service_role:SELECT(last_sent_at) service_role:SELECT(user_id) service_role:UPDATE(attempts) service_role:UPDATE(code_hash) service_role:UPDATE(expires_at) service_role:UPDATE(hour_count) service_role:UPDATE(hour_start) service_role:UPDATE(last_sent_at) service_role:UPDATE(user_id)
store_configs|authenticated:INSERT(config) authenticated:INSERT(seller_id) authenticated:SELECT(config) authenticated:SELECT(seller_id) authenticated:SELECT(updated_at) authenticated:UPDATE(config) service_role:INSERT(config) service_role:INSERT(seller_id) service_role:INSERT(updated_at) service_role:REFERENCES(config) service_role:REFERENCES(seller_id) service_role:REFERENCES(updated_at) service_role:SELECT(config) service_role:SELECT(seller_id) service_role:SELECT(updated_at) service_role:UPDATE(config) service_role:UPDATE(seller_id) service_role:UPDATE(updated_at)
```

---

## Schema metadata appendix (round 4 follow-up, dumped 2026-12-03 ~18:13 EET)

Reviewer asked for: function EXECUTE privileges / security-definer inventory, FORCE RLS status, table ownership, views, sequences, default privileges.

Notes on reading this dump:

- **FORCE RLS**: not enabled on any table. This matches the standard Supabase posture: the app never connects as a table owner (PostgREST uses anon/authenticated; owners are postgres/supabase_admin), so RLS already binds every app role. FORCE ROW LEVEL SECURITY would only matter if an owner role were ever used by the app.
- **Views**: exactly one — `platform_settings_public` (intentional public read of non-secret platform settings).
- **Functions**: all privileged functions are `security definer` owned by postgres and re-check authorization internally (admin_* functions check admin via admin_access/assert_admin_aal2; set_gateway_enabled re-checks auth.uid() + active seller + sealed row). No function grants EXECUTE to anon except via the Supabase default privileges below; write-path RPCs verify the caller inside the function body.
- **Default privileges**: standard Supabase grants (anon/authenticated get table DML + function EXECUTE by default). Row-level security and in-function checks are the actual gates; migration 0132 demonstrates the project revoking a specific column privilege where defaults are too broad.

Verbatim output:

```
=== TABLES: owner, RLS, FORCE RLS ===
admin_email_code_log|postgres|t|f
admin_email_codes|postgres|t|f
admin_security|postgres|t|f
admins|postgres|t|f
audit_log|postgres|t|f
coupon_uses|postgres|t|f
csp_reports|postgres|t|f
customers|postgres|t|f
feedback|postgres|t|f
google_nonces|postgres|t|f
google_rotation_marker|postgres|t|f
help_messages|postgres|t|f
help_tickets|postgres|t|f
leads|postgres|t|f
order_items|postgres|t|f
order_payments|postgres|t|f
order_refunds|postgres|t|f
orders|postgres|t|f
password_reset_codes|postgres|t|f
payment_exception_notifications|postgres|t|f
platform_connections|postgres|t|f
platform_events|postgres|t|f
platform_pull|postgres|t|f
platform_requests|postgres|t|f
platform_settings|postgres|t|f
products|postgres|t|f
push_subscriptions|postgres|t|f
rate_limits|postgres|t|f
schema_migrations|postgres|t|f
seller_gateways|postgres|t|f
seller_plans|postgres|t|f
seller_sources|postgres|t|f
sellers|postgres|t|f
signup_codes|postgres|t|f
store_configs|postgres|t|f
=== VIEWS (public) ===
platform_settings_public|t
=== FUNCTIONS: security definer + EXECUTE grants (public) ===
account_exists_by_email|t|postgres|{postgres=X/postgres,service_role=X/postgres}
admin_access|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_audit_log|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_create_replacement|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_drop_push_subscription|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_email_verified|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_get_settings|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_issue_email_code|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_list_feedback|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_list_sellers|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_lookup_order|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_payment_exceptions|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_review_payment_exception|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_revoke_seller_plan|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_save_push_subscription|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_session_id|f|postgres|
admin_set_feedback_state|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_set_seller_plan|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_set_seller_status|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_stats|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_totp_enrolled|t|postgres|{postgres=X/postgres,service_role=X/postgres}
admin_totp_required|t|postgres|{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
admin_update_settings|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
admin_verify_email_code|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
advance_platform_pull_cursor|t|postgres|{postgres=X/postgres,service_role=X/postgres}
anonymize_customer|t|postgres|{postgres=X/postgres,service_role=X/postgres}
assert_admin_aal2|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
audit_auth_signin|t|postgres|{postgres=X/postgres,service_role=X/postgres}
audit_google_rotation_failed|t|postgres|{postgres=X/postgres,service_role=X/postgres}
audit_log_purge|t|postgres|{postgres=X/postgres}
audit_log_sanitize|f|postgres|{postgres=X/postgres}
audit_order_change|t|postgres|{postgres=X/postgres}
canonical_email|f|postgres|
capture_lead|t|postgres|{postgres=X/postgres,service_role=X/postgres}
check_reset_code|t|postgres|{postgres=X/postgres,service_role=X/postgres}
check_signup_code|t|postgres|{postgres=X/postgres,service_role=X/postgres}
claim_failed_payment_exceptions|t|postgres|{postgres=X/postgres,service_role=X/postgres}
claim_first_admin|t|postgres|{postgres=X/postgres,service_role=X/postgres}
claim_google_rotation|t|postgres|{postgres=X/postgres,service_role=X/postgres}
complete_google_profile|t|postgres|{postgres=X/postgres,service_role=X/postgres}
confirmed_user_by_email|t|postgres|{postgres=X/postgres,service_role=X/postgres}
consume_rate_limit|t|postgres|{postgres=X/postgres,service_role=X/postgres}
create_order|f|postgres|{postgres=X/postgres,authenticated=X/postgres}
customer_orders|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
daily_digest|t|postgres|{postgres=X/postgres,service_role=X/postgres}
drop_push_subscription|t|postgres|{postgres=X/postgres,service_role=X/postgres}
enforce_unique_email|t|postgres|{postgres=X/postgres}
finish_google_rotation|t|postgres|{postgres=X/postgres,service_role=X/postgres}
finish_platform_pull|t|postgres|{postgres=X/postgres,service_role=X/postgres}
free_plan_limit|t|postgres|{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
free_plan_limit_max|f|postgres|
free_plan_limit_min|f|postgres|
get_gateway_for_webhook|t|postgres|{postgres=X/postgres,service_role=X/postgres}
get_platform_connection|t|postgres|{postgres=X/postgres,service_role=X/postgres}
get_platform_pull|t|postgres|{postgres=X/postgres,service_role=X/postgres}
get_public_order|t|postgres|{postgres=X/postgres,service_role=X/postgres}
get_public_store|t|postgres|{postgres=X/postgres,service_role=X/postgres}
get_quote_data|t|postgres|{postgres=X/postgres,service_role=X/postgres}
google_account_state|t|postgres|{postgres=X/postgres,service_role=X/postgres}
google_new_nonce|t|postgres|{postgres=X/postgres,service_role=X/postgres}
google_rotation_pending|t|postgres|{postgres=X/postgres,service_role=X/postgres}
google_use_nonce|t|postgres|{postgres=X/postgres,service_role=X/postgres}
handle_new_user|t|postgres|{postgres=X/postgres}
help_add_message|t|postgres|{postgres=X/postgres,service_role=X/postgres}
help_admin_delete|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
help_admin_end|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
help_admin_mark_read|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
help_admin_note|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
help_admin_reply|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
help_admin_set_status|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
help_close_ticket|t|postgres|{postgres=X/postgres,service_role=X/postgres}
help_insert_transfer_if_renamed|t|postgres|{postgres=X/postgres}
help_list_tickets|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
help_open_ticket|t|postgres|{postgres=X/postgres,service_role=X/postgres}
help_staff_reply|t|postgres|{postgres=X/postgres,service_role=X/postgres}
help_sweep|t|postgres|{postgres=X/postgres,service_role=X/postgres}
help_ticket_thread|t|postgres|{postgres=X/postgres,service_role=X/postgres}
help_touch_ticket|t|postgres|{postgres=X/postgres}
help_visitor_delete|t|postgres|{postgres=X/postgres,service_role=X/postgres}
ingest_platform_order|t|postgres|{postgres=X/postgres,service_role=X/postgres}
is_admin|t|postgres|{postgres=X/postgres}
issue_reset_code|t|postgres|{postgres=X/postgres,service_role=X/postgres}
issue_signup_code|t|postgres|{postgres=X/postgres,service_role=X/postgres}
jwt_role|f|postgres|
list_due_platform_pulls|t|postgres|{postgres=X/postgres,service_role=X/postgres}
list_open_products|t|postgres|{postgres=X/postgres,service_role=X/postgres}
list_open_stores|t|postgres|{postgres=X/postgres,service_role=X/postgres}
list_pending_google_rotations|t|postgres|{postgres=X/postgres,service_role=X/postgres}
list_pending_payment_exceptions|t|postgres|{postgres=X/postgres,service_role=X/postgres}
list_platform_connections|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
list_platform_pull|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
list_push_subscriptions|t|postgres|{postgres=X/postgres,service_role=X/postgres}
mark_google_link_rotation|t|postgres|{postgres=X/postgres}
mark_payment_exception_alert|t|postgres|{postgres=X/postgres,service_role=X/postgres}
mask_customer_name|f|postgres|
max_order_total|f|postgres|
my_plan|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
one_profile_guard|t|postgres|{postgres=X/postgres}
order_items_final_guard|f|postgres|{postgres=X/postgres}
order_items_lock_pending|f|postgres|{postgres=X/postgres}
order_refunds_guard|t|postgres|{postgres=X/postgres}
order_refunds_no_delete|f|postgres|{postgres=X/postgres}
orders_before_delete_quota|f|postgres|{postgres=X/postgres}
orders_before_insert|t|postgres|{postgres=X/postgres}
orders_before_reopen|t|postgres|{postgres=X/postgres}
orders_delete_final_guard|f|postgres|{postgres=X/postgres}
orders_guard_review|f|postgres|{postgres=X/postgres}
orders_insert_normalize|f|postgres|{postgres=X/postgres}
orders_paid_cancel_audit|t|postgres|{postgres=X/postgres}
orders_payment_status_guard|f|postgres|{postgres=X/postgres}
orders_payment_transition_audit|t|postgres|{postgres=X/postgres}
orders_payment_transition_guard|f|postgres|{postgres=X/postgres}
orders_protect_public_id|f|postgres|{postgres=X/postgres}
orders_refund_record|t|postgres|{postgres=X/postgres}
orders_total_refund_lock|t|postgres|{postgres=X/postgres}
platform_settings_direct_audit|t|postgres|{postgres=X/postgres}
prepare_gateway_checkout|t|postgres|{postgres=X/postgres,service_role=X/postgres}
prepare_signup_email|t|postgres|{postgres=X/postgres,service_role=X/postgres}
prevent_audit_mutation|f|postgres|{postgres=X/postgres}
products_limit|t|postgres|{postgres=X/postgres}
purge_platform_events|t|postgres|{postgres=X/postgres,service_role=X/postgres}
purge_platform_requests|t|postgres|{postgres=X/postgres,service_role=X/postgres}
rate_feedback|t|postgres|{postgres=X/postgres,service_role=X/postgres}
recalculate_order_total|t|postgres|{postgres=X/postgres}
record_csp_report|t|postgres|{postgres=X/postgres,service_role=X/postgres}
record_gateway_intention|t|postgres|{postgres=X/postgres,service_role=X/postgres}
record_gateway_payment|t|postgres|{postgres=X/postgres,service_role=X/postgres}
record_payment_exception_attempt|t|postgres|{postgres=X/postgres,service_role=X/postgres}
remove_platform_connection|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
request_platform|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
reserved_store_slug|f|postgres|
review_order|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
revoke_user_sessions|t|postgres|{postgres=X/postgres,service_role=X/postgres}
save_platform_connection|t|postgres|{postgres=X/postgres,service_role=X/postgres}
save_platform_pull|t|postgres|{postgres=X/postgres,service_role=X/postgres}
save_source_step|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
seller_gateways_sync_pay_options|t|postgres|{postgres=X/postgres}
seller_gateways_touch|f|postgres|{postgres=X/postgres}
seller_is_active|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
seller_is_suspended|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
seller_mark_refund_state|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
seller_monthly_order_limit|t|postgres|{postgres=X/postgres}
set_gateway_enabled|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
set_google_rotation|t|postgres|{postgres=X/postgres,service_role=X/postgres}
set_store|t|postgres|{postgres=X/postgres,authenticated=X/postgres}
store_configs_touch|f|postgres|{postgres=X/postgres}
store_reviews|t|postgres|{postgres=X/postgres,service_role=X/postgres}
submit_feedback|t|postgres|{postgres=X/postgres,service_role=X/postgres}
submit_feedback_v2|t|postgres|{postgres=X/postgres,service_role=X/postgres}
submit_store_order|t|postgres|{postgres=X/postgres,service_role=X/postgres}
touch_updated_at|f|postgres|{postgres=X/postgres}
unconfirmed_user_by_email|t|postgres|{postgres=X/postgres,service_role=X/postgres}
update_order_details|f|postgres|{postgres=X/postgres,authenticated=X/postgres}
validate_order_items|f|postgres|
=== SEQUENCES (public) ===
admin_email_code_log_id_seq|postgres
audit_log_id_seq|postgres
csp_reports_id_seq|postgres
=== DEFAULT PRIVILEGES ===
supabase_admin|S|{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}
supabase_admin|r|{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}
supabase_admin|f|{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}
postgres|r|{postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
postgres|f|{postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
postgres|S|{postgres=rwU/postgres,anon=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}
supabase_auth_admin|r|{postgres=arwdDxtm/supabase_auth_admin,dashboard_user=arwdDxtm/supabase_auth_admin}
supabase_auth_admin|S|{postgres=rwU/supabase_auth_admin,dashboard_user=rwU/supabase_auth_admin}
supabase_auth_admin|f|{postgres=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin}
supabase_admin|S|{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}
supabase_admin|r|{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}
supabase_admin|f|{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}
supabase_admin|r|{postgres=a*r*w*d*D*x*t*m*/supabase_admin}
supabase_admin|f|{postgres=X*/supabase_admin}
supabase_admin|S|{postgres=r*w*U*/supabase_admin}
supabase_admin|r|{postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}
supabase_admin|f|{postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}
supabase_admin|S|{postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}
supabase_admin|S|{postgres=rwU/supabase_admin,dashboard_user=rwU/supabase_admin}
supabase_admin|f|{postgres=X/supabase_admin,dashboard_user=X/supabase_admin}
supabase_admin|r|{postgres=a*r*wdDxtm/supabase_admin,dashboard_user=arwdDxtm/supabase_admin}
postgres|S|{postgres=rwU/postgres}
postgres|f|{postgres=X/postgres}
postgres|r|{postgres=arwdDxtm/postgres,service_role=Dxtm/postgres}
postgres|f|{postgres=X/postgres}
```
