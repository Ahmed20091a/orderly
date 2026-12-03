# Round-7 evidence: payment guards, seller status, definer inventory, supabase_admin defaults

Generated 2026-12-03 18:43 EET on prod (migration 0133 applied 18:43). All prod tests ran inside transactions that were rolled back, as test seller 3 via role authenticated with JWT claims (same privilege path PostgREST uses). Fixtures created as postgres inside the transaction and rolled back; no rows persist.

## 1. Payment guards (11.2)

Triggers on public.orders (BEFORE UPDATE unless noted):
```
orders_insert_normalize | CREATE TRIGGER orders_insert_normalize BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_insert_normalize()
orders_payment_status_guard | CREATE TRIGGER orders_payment_status_guard BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_payment_status_guard()
orders_payment_transition_guard | CREATE TRIGGER orders_payment_transition_guard BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION orders_payment_transition_guard()
```

Bodies (current, after 0133):
```sql
CREATE OR REPLACE FUNCTION public.orders_insert_normalize()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if current_user <> 'authenticated' then return new; end if;
  if new.payment_status is distinct from 'unpaid' then raise exception 'invalid_payment_transition'; end if;
  new.total := 0;
  return new;
end $function$

CREATE OR REPLACE FUNCTION public.orders_payment_status_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if current_user = 'authenticated'
     and new.payment_status = 'paid' and old.payment_status is distinct from 'paid'
     and (old.paymob_order_id is not null
          or exists (select 1 from public.order_payments p
                      where p.order_id = old.id and p.outcome in ('paid', 'amount_mismatch', 'duplicate_paid', 'order_closed', 'order_mismatch'))) then
    raise exception 'gateway_paid_only';
  end if;
  return new;
end $function$

CREATE OR REPLACE FUNCTION public.orders_payment_transition_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if current_user <> 'authenticated' then return new; end if;
  if new.payment_status is not distinct from old.payment_status then return new; end if;
  if old.payment_status = 'unpaid' and new.payment_status in ('partial', 'paid') then return new; end if;
  if old.payment_status = 'partial' and new.payment_status in ('paid', 'refunded', 'unpaid') then return new; end if;
  if old.payment_status = 'paid' and new.payment_status = 'refunded' then return new; end if;
  raise exception 'invalid_payment_transition';
end $function$

```

What changed: before 0133 the paid-flip guard fired only when an order_payments row existed. A Paymob-bound order (orders.paymob_order_id set at pay start) with no payment row yet could still be marked paid by its seller. 0133 closes that window. Manual orders (no gateway intention) are unchanged, since cash/InstaPay/wallet payments must stay seller-confirmable (intended). Pre-0133 behaviour of that window, observed on prod at 18:39 before the fix: UPDATE 1 (allowed). Post-0133 result below.

### Direct-REST path (UPDATE as authenticated) and order-insert path, prod, rolled back, AFTER 0133
```
T1 manual (cash) order unpaid->paid by seller via direct UPDATE (intended manual flow):
T2 order with a recorded gateway payment row: unpaid->paid by seller via direct UPDATE (expect gateway_paid_only):
ERROR:  gateway_paid_only
T3 same order via RPC update_order_details (expect rejection):
ERROR:  invalid_items
T4 order bound to a paymob intention but NO payment row yet: unpaid->paid direct UPDATE (shows current guard scope):
ERROR:  gateway_paid_only
T5 unpaid->refunded (expect invalid_payment_transition):
ERROR:  invalid_payment_transition
T6 direct INSERT of a new order with payment_status=paid (expect invalid_payment_transition):
ERROR:  invalid_payment_transition
T7 seller writes order_payments directly (expect permission denied):
ERROR:  permission denied for table order_payments
```
T1 shows no error because it succeeded (UPDATE 1, filtered from this listing). T4 is refused after 0133. T3 hit invalid_items because its fixture had no line items; R1/R2 below redo it with a valid payload. R2 returning the order id is the control: the same RPC works when payment_status stays unpaid.

### RPC path: update_order_details (SECURITY INVOKER, so the guards see role authenticated)
```
R1 update_order_details RPC on gateway-bound order, payment_status=paid:
ERROR:  gateway_paid_only
PL/pgSQL function update_order_details(uuid,jsonb,jsonb) line 30 at SQL statement
R2 same RPC, payment_status left unpaid (control, should succeed):
44444444-4444-4444-4444-444444444444
S1 seller UPDATE sellers.status (expect permission denied):
ERROR:  permission denied for table sellers
S2 seller INSERT with explicit status (expect permission denied):
ERROR:  permission denied for table sellers
```
Other writers of payment_status among SECURITY DEFINER functions: record_gateway_payment, record_gateway_intention, prepare_gateway_checkout, ingest_platform_order, submit_store_order, get_public_order, customer_orders (all server-side, EXECUTE service_role only except customer_orders and admin_create_replacement, which do not flip an order to paid for a seller); review_order is authenticated-callable and only READS payment_status. Regression: scripts/payment-guard-intention-check.mjs 7/7 in test:db.

## 2. sellers.status default, triggers, and what a new account gets (11.3)
```
## sellers
status|'active'::text
one_profile_sellers|CREATE TRIGGER one_profile_sellers BEFORE INSERT OR UPDATE OF id ON public.sellers FOR EACH ROW EXECUTE FUNCTION one_profile_guard()
sellers_touch_updated_at|CREATE TRIGGER sellers_touch_updated_at BEFORE UPDATE ON public.sellers FOR EACH ROW EXECUTE FUNCTION touch_updated_at()
sellers_currency_check|CHECK ((currency = ANY (ARRAY['EGP'::text, 'SAR'::text, 'AED'::text, 'USD'::text])))
sellers_status_check|CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text])))
sellers_store_name_check|CHECK (((char_length(store_name) >= 2) AND (char_length(store_name) <= 80)))
sellers_store_slug_format|CHECK (((store_slug IS NULL) OR (store_slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'::text)))
sellers_insert_own|a||((id = auth.uid()) AND (status = 'active'::text))
sellers_select_own|r|(id = auth.uid())|
sellers_update_active_only|w|( SELECT seller_is_active() AS seller_is_active)|( SELECT seller_is_active() AS seller_is_active)
sellers_update_own|w|(id = auth.uid())|(id = auth.uid())
authenticated|INSERT|currency
authenticated|UPDATE|currency
authenticated|INSERT|email
authenticated|INSERT|id
authenticated|INSERT|owner_name
authenticated|UPDATE|owner_name
authenticated|INSERT|phone
authenticated|UPDATE|phone
authenticated|INSERT|show_contact_on_tracking
authenticated|UPDATE|show_contact_on_tracking
authenticated|INSERT|store_name
authenticated|UPDATE|store_name
authenticated|UPDATE|updated_at
authenticated|INSERT|whatsapp
authenticated|UPDATE|whatsapp
```
Reading: sellers.status default is 'active' (check: active|suspended). Triggers on sellers: one_profile_sellers, sellers_touch_updated_at, neither touches status. authenticated has INSERT/UPDATE column grants WITHOUT status, so a seller can neither choose nor change it (S1/S2 above: permission denied). The signup path is the auth.users trigger handle_new_user (SECURITY DEFINER), which inserts without a status, so the default applies. Fresh-account test (real PostgreSQL, same migrations): scripts/signup-trigger-check.mjs 17/17, including: new seller is active, EGP, contact opt-in off; signup metadata that tries to set status=suspended, currency or id is ignored. Creating a real auth user on prod was not done (it cannot be undone without a delete, which is not allowed).

## 3. assert_admin_aal2() and is_admin() and the full SECURITY DEFINER inventory
```sql
CREATE OR REPLACE FUNCTION public.admin_session_id()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  return nullif(auth.jwt() ->> 'session_id', '')::uuid;
exception when others then
  return null;
end;
$function$

CREATE OR REPLACE FUNCTION public.assert_admin_aal2()
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_sid text := coalesce(auth.jwt() ->> 'session_id', '');
  v_aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if v_sid !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'not_authenticated';
  end if;
  if not exists (select 1 from auth.sessions where id = v_sid::uuid and user_id = auth.uid()) then
    raise exception 'not_authenticated';
  end if;
  if not public.is_admin() then
    raise exception 'forbidden';
  end if;
  if v_aal <> 'aal2' then
    if public.admin_totp_required() then
      raise exception 'mfa_required';  -- authenticator enrolled and required: present aal2
    end if;
    if (select s.require_totp from public.admin_security s where s.id) then
      raise exception 'totp_enrollment_required';  -- mandatory TOTP: enrol an authenticator first
    end if;
    if not public.admin_email_verified() then
      raise exception 'mfa_required';
    end if;
  end if;
end $function$

CREATE OR REPLACE FUNCTION public.is_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (select 1 from public.admins a where a.user_id = auth.uid());
$function$

CREATE OR REPLACE FUNCTION public.seller_is_active()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (select 1 from public.sellers s where s.id = auth.uid() and s.status = 'active');
$function$

```

Inventory: every SECURITY DEFINER function in public (128), classified from pg_proc ACLs and bodies. Class counts: 68 server-only (EXECUTE for service_role/postgres only, no anon/authenticated grant), 42 API-callable with an in-body caller check, 17 trigger functions (not callable via the API), 1 API-callable without a caller check: free_plan_limit() (returns the platform free-plan monthly order cap from platform_settings; a public number, read-only, intentional). No function has a NULL ACL (no implicit PUBLIC EXECUTE). All have a pinned search_path.

name | args | class | ACL
```
account_exists_by_email | p_email text | server-only | {postgres=X/postgres,service_role=X/postgres}
admin_access |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_audit_log | p_limit integer | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_create_replacement | p_code text, p_reason text | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_drop_push_subscription | p_endpoint text | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_email_verified |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_get_settings |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_issue_email_code | p_hash text | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_list_feedback |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_list_sellers |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_lookup_order | p_code text | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_payment_exceptions |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_review_payment_exception | p_id uuid, p_state text | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_revoke_seller_plan | p_seller uuid | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_save_push_subscription | p_endpoint text, p_p256dh text, p_auth text | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_set_feedback_state | p_id uuid, p_action text | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_set_seller_plan | p_seller uuid, p_monthly_limit integer, p_expires_at timestamp with time zone, p_note text | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_set_seller_status | p_seller_id uuid, p_status text | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_stats |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_totp_enrolled |  | server-only | {postgres=X/postgres,service_role=X/postgres}
admin_totp_required |  | api+check | {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
admin_update_settings | p_settings jsonb | api+check | {postgres=X/postgres,authenticated=X/postgres}
admin_verify_email_code | p_hash text | api+check | {postgres=X/postgres,authenticated=X/postgres}
advance_platform_pull_cursor | p_seller uuid, p_platform text, p_id bigint | server-only | {postgres=X/postgres,service_role=X/postgres}
anonymize_customer | p_user uuid | server-only | {postgres=X/postgres,service_role=X/postgres}
assert_admin_aal2 |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
audit_auth_signin | p_outcome text, p_identity_hash text | server-only | {postgres=X/postgres,service_role=X/postgres}
audit_google_rotation_failed | p_user uuid, p_reason text | server-only | {postgres=X/postgres,service_role=X/postgres}
audit_log_purge | p_older_than interval | server-only | {postgres=X/postgres}
audit_order_change |  | trigger | {postgres=X/postgres}
capture_lead | p_slug text, p_name text, p_phone text, p_lines jsonb | server-only | {postgres=X/postgres,service_role=X/postgres}
check_reset_code | p_user uuid, p_hash text | server-only | {postgres=X/postgres,service_role=X/postgres}
check_signup_code | p_user uuid, p_hash text | server-only | {postgres=X/postgres,service_role=X/postgres}
claim_failed_payment_exceptions | p_limit integer | server-only | {postgres=X/postgres,service_role=X/postgres}
claim_first_admin | p_user_id uuid | server-only | {postgres=X/postgres,service_role=X/postgres}
claim_google_rotation | p_user uuid | server-only | {postgres=X/postgres,service_role=X/postgres}
complete_google_profile | p_user uuid, p_type text, p_name text, p_phone text | server-only | {postgres=X/postgres,service_role=X/postgres}
confirmed_user_by_email | p_email text | server-only | {postgres=X/postgres,service_role=X/postgres}
consume_rate_limit | p_scope text, p_identity_hash text, p_limit integer, p_window_seconds integer | server-only | {postgres=X/postgres,service_role=X/postgres}
customer_orders |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
daily_digest |  | server-only | {postgres=X/postgres,service_role=X/postgres}
drop_push_subscription | p_endpoint text | server-only | {postgres=X/postgres,service_role=X/postgres}
enforce_unique_email |  | trigger | {postgres=X/postgres}
finish_google_rotation | p_user uuid, p_token uuid | server-only | {postgres=X/postgres,service_role=X/postgres}
finish_platform_pull | p_seller uuid, p_platform text, p_status text, p_since timestamp with time zone, p_since_id bigint | server-only | {postgres=X/postgres,service_role=X/postgres}
free_plan_limit |  | api-NO-CHECK(intentional constant getter) | {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
get_gateway_for_webhook | p_seller uuid, p_gateway text | server-only | {postgres=X/postgres,service_role=X/postgres}
get_platform_connection | p_token text, p_platform text | server-only | {postgres=X/postgres,service_role=X/postgres}
get_platform_pull | p_seller uuid, p_platform text | server-only | {postgres=X/postgres,service_role=X/postgres}
get_public_order | p_public_id text | server-only | {postgres=X/postgres,service_role=X/postgres}
get_public_store | p_slug text | server-only | {postgres=X/postgres,service_role=X/postgres}
get_quote_data | p_slug text | server-only | {postgres=X/postgres,service_role=X/postgres}
google_account_state | p_user uuid | server-only | {postgres=X/postgres,service_role=X/postgres}
google_new_nonce | p_nonce text, p_ttl_seconds integer | server-only | {postgres=X/postgres,service_role=X/postgres}
google_rotation_pending | p_user uuid | server-only | {postgres=X/postgres,service_role=X/postgres}
google_use_nonce | p_nonce text, p_user uuid | server-only | {postgres=X/postgres,service_role=X/postgres}
handle_new_user |  | trigger | {postgres=X/postgres}
help_add_message | p_ticket uuid, p_claim text, p_body text | server-only | {postgres=X/postgres,service_role=X/postgres}
help_admin_delete | p_ticket uuid | api+check | {postgres=X/postgres,authenticated=X/postgres}
help_admin_end | p_ticket uuid, p_text text | api+check | {postgres=X/postgres,authenticated=X/postgres}
help_admin_mark_read | p_ticket uuid | api+check | {postgres=X/postgres,authenticated=X/postgres}
help_admin_note | p_ticket uuid, p_body text | api+check | {postgres=X/postgres,authenticated=X/postgres}
help_admin_reply | p_ticket uuid, p_body text, p_label text, p_author text | api+check | {postgres=X/postgres,authenticated=X/postgres}
help_admin_set_status | p_ticket uuid, p_status text | api+check | {postgres=X/postgres,authenticated=X/postgres}
help_close_ticket | p_ticket uuid, p_claim text | server-only | {postgres=X/postgres,service_role=X/postgres}
help_insert_transfer_if_renamed | p_ticket uuid, p_label text | server-only | {postgres=X/postgres}
help_list_tickets | p_limit integer | api+check | {postgres=X/postgres,authenticated=X/postgres}
help_open_ticket | p_name text, p_phone text, p_topic text, p_body text, p_user uuid, p_seller uuid | server-only | {postgres=X/postgres,service_role=X/postgres}
help_staff_reply | p_ticket uuid, p_label text, p_body text | server-only | {postgres=X/postgres,service_role=X/postgres}
help_sweep |  | server-only | {postgres=X/postgres,service_role=X/postgres}
help_ticket_thread | p_ticket uuid, p_claim text | server-only | {postgres=X/postgres,service_role=X/postgres}
help_touch_ticket |  | trigger | {postgres=X/postgres}
help_visitor_delete | p_ticket uuid, p_claim text | server-only | {postgres=X/postgres,service_role=X/postgres}
ingest_platform_order | p_token text, p_platform text, p_external_id text, p_customer jsonb, p_items jsonb, p_shipping numeric, p_discount numeric | server-only | {postgres=X/postgres,service_role=X/postgres}
is_admin |  | server-only | {postgres=X/postgres}
issue_reset_code | p_user uuid, p_hash text | server-only | {postgres=X/postgres,service_role=X/postgres}
issue_signup_code | p_user uuid, p_hash text | server-only | {postgres=X/postgres,service_role=X/postgres}
list_due_platform_pulls |  | server-only | {postgres=X/postgres,service_role=X/postgres}
list_open_products | p_q text, p_limit integer | server-only | {postgres=X/postgres,service_role=X/postgres}
list_open_stores | p_limit integer | server-only | {postgres=X/postgres,service_role=X/postgres}
list_pending_google_rotations | p_older_than_minutes integer | server-only | {postgres=X/postgres,service_role=X/postgres}
list_pending_payment_exceptions | p_limit integer | server-only | {postgres=X/postgres,service_role=X/postgres}
list_platform_connections |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
list_platform_pull |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
list_push_subscriptions |  | server-only | {postgres=X/postgres,service_role=X/postgres}
mark_google_link_rotation |  | trigger | {postgres=X/postgres}
mark_payment_exception_alert | p_id uuid, p_email boolean, p_push boolean | server-only | {postgres=X/postgres,service_role=X/postgres}
my_plan |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
one_profile_guard |  | trigger | {postgres=X/postgres}
order_refunds_guard |  | trigger | {postgres=X/postgres}
orders_before_insert |  | trigger | {postgres=X/postgres}
orders_before_reopen |  | trigger | {postgres=X/postgres}
orders_paid_cancel_audit |  | trigger | {postgres=X/postgres}
orders_payment_transition_audit |  | trigger | {postgres=X/postgres}
orders_refund_record |  | trigger | {postgres=X/postgres}
orders_total_refund_lock |  | trigger | {postgres=X/postgres}
platform_settings_direct_audit |  | trigger | {postgres=X/postgres}
prepare_gateway_checkout | p_public_id text, p_gateway text | server-only | {postgres=X/postgres,service_role=X/postgres}
prepare_signup_email | p_email text | server-only | {postgres=X/postgres,service_role=X/postgres}
products_limit |  | trigger | {postgres=X/postgres}
purge_platform_events |  | server-only | {postgres=X/postgres,service_role=X/postgres}
purge_platform_requests |  | server-only | {postgres=X/postgres,service_role=X/postgres}
rate_feedback | p_id uuid, p_rating smallint, p_token text | server-only | {postgres=X/postgres,service_role=X/postgres}
recalculate_order_total |  | trigger | {postgres=X/postgres}
record_csp_report | p_directive text, p_blocked_uri text, p_document_url text, p_disposition text, p_identity_hash text | server-only | {postgres=X/postgres,service_role=X/postgres}
record_gateway_intention | p_public_id text, p_paymob_order text | server-only | {postgres=X/postgres,service_role=X/postgres}
record_gateway_payment | p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean, p_paymob_order text, p_integration text, p_currency text | server-only | {postgres=X/postgres,service_role=X/postgres}
record_payment_exception_attempt | p_txn text, p_sent boolean | server-only | {postgres=X/postgres,service_role=X/postgres}
remove_platform_connection | p_platform text | api+check | {postgres=X/postgres,authenticated=X/postgres}
request_platform | p_name text | api+check | {postgres=X/postgres,authenticated=X/postgres}
review_order | p_order_id uuid, p_decision text | api+check | {postgres=X/postgres,authenticated=X/postgres}
revoke_user_sessions | p_user uuid | server-only | {postgres=X/postgres,service_role=X/postgres}
save_platform_connection | p_seller uuid, p_platform text, p_token text, p_sealed text | server-only | {postgres=X/postgres,service_role=X/postgres}
save_platform_pull | p_seller uuid, p_platform text, p_host text, p_sealed text | server-only | {postgres=X/postgres,service_role=X/postgres}
save_source_step | p_platform text, p_step integer, p_skipped boolean, p_done boolean | api+check | {postgres=X/postgres,authenticated=X/postgres}
seller_gateways_sync_pay_options |  | trigger | {postgres=X/postgres}
seller_is_active |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
seller_is_suspended |  | api+check | {postgres=X/postgres,authenticated=X/postgres}
seller_mark_refund_state | p_order uuid, p_state text, p_reason text | api+check | {postgres=X/postgres,authenticated=X/postgres}
seller_monthly_order_limit | p_seller uuid | server-only | {postgres=X/postgres}
set_gateway_enabled | p_gateway text, p_enabled boolean | api+check | {postgres=X/postgres,authenticated=X/postgres}
set_google_rotation | p_user uuid, p_pending boolean | server-only | {postgres=X/postgres,service_role=X/postgres}
set_store | p_slug text, p_open boolean | api+check | {postgres=X/postgres,authenticated=X/postgres}
store_reviews | p_slug text | server-only | {postgres=X/postgres,service_role=X/postgres}
submit_feedback | p_body text, p_rating smallint, p_kind text, p_name text, p_store_slug text | server-only | {postgres=X/postgres,service_role=X/postgres}
submit_feedback_v2 | p_body text, p_rating smallint, p_kind text, p_name text, p_store_slug text | server-only | {postgres=X/postgres,service_role=X/postgres}
submit_store_order | p_slug text, p_customer jsonb, p_lines jsonb, p_user uuid, p_pricing jsonb, p_idem text | server-only | {postgres=X/postgres,service_role=X/postgres}
unconfirmed_user_by_email | p_email text | server-only | {postgres=X/postgres,service_role=X/postgres}
```

## 4. supabase_admin default privileges

Findings (prod, 18:41):
- Owners in public: all 35 tables, the 1 view, 3 sequences and all 154 functions are owned by postgres. Zero objects are owned by supabase_admin. Our migrations run as postgres (current_user postgres, not superuser).
- Default ACLs keyed to supabase_admin apply only to objects that supabase_admin itself creates (Supabase platform internals and dashboard-created objects). They do not touch anything the app creates.
- Our default ACL rows for postgres in public are the ones 0134 (proposed, awaiting Ahmed) would tighten.
- Can we change the supabase_admin rows? Tested in a rolled-back transaction: ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public REVOKE ALL ON TABLES ... returns 'permission denied to change default privileges'. The role is platform-managed and not available to the app; changing it would also risk breaking Supabase's own tooling. Nothing was applied.
- Conclusion: the gap is a platform default, not reachable by app objects. Compensating controls: RLS on all 35 tables, explicit column grants, EXECUTE revoked from PUBLIC on every definer function (inventory above).
