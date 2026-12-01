-- 0097: reviewer round 5.
-- 1) record_gateway_payment: explicit input validation for the amount (null or negative
--    is rejected as 'invalid' instead of silently coalescing to 0 / amount_mismatch), and
--    the integration-id comparison now applies the same normalization as the save action
--    and the webhook allowlist: trim every configured entry, drop empties, trim the
--    callback value. "6083651, 6083652" (space after the comma) now matches everywhere.
-- 2) Durable payment-exception outbox: every exception outcome inserts a
--    payment_exception_notifications row in the same transaction as the payment row, so
--    a failed or rate-limited email never leaves an exception unnoticed. The webhook marks
--    the row sent after a successful email; the daily cron retries pending rows.
-- 3) Drop the legacy rate_feedback(uuid, smallint) overload. All deployed clients use the
--    token-based rate_feedback(uuid, text, smallint); the stub permanently returned false
--    and only existed for old-client grace. scripts/rating-token-check.mjs asserts the
--    2-argument signature is never reintroduced.

-- ---- 1+2: function ----
create or replace function public.record_gateway_payment(p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean, p_paymob_order text default null::text, p_integration text default null::text, p_currency text default null::text)
 returns text
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  o public.orders%rowtype;
  expected bigint;
  n int;
  v_out text;
  v_ret text;
  v_cur text;
  v_constraint text;
  v_no_paymob_order boolean;
  v_conflicting_paymob_order boolean;
  v_order_mismatch boolean;
  v_integration_ids text;
  v_payment_id uuid;
begin
  if p_success is null then return 'invalid'; end if;
  -- explicit amount validation: never coerce a missing or negative amount into a payment row
  if p_amount_cents is null or p_amount_cents < 0 then return 'invalid'; end if;
  -- (3) gateway allowlist: the only gateway the platform records through this function.
  if p_gateway is null or p_gateway <> 'paymob' then return 'invalid'; end if;
  if p_ref_prefix is null or p_ref_prefix !~ '^[0-9a-f]{32}$' or p_txn is null or btrim(p_txn) = '' or char_length(p_txn) > 64 then
    return 'invalid';
  end if;
  -- (3) seller must exist and must actually have this gateway configured and switched on.
  select currency into v_cur from public.sellers where id = p_seller;
  if not found then return 'unknown_seller'; end if;
  select sg.fields ->> 'integrationId' into v_integration_ids
    from public.seller_gateways sg
   where sg.seller_id = p_seller and sg.gateway = p_gateway and sg.enabled;
  if not found then return 'invalid'; end if;
  -- (4) integration binding: the callback's integration id must be one the seller configured
  -- on this gateway. Same normalization as the save action and the webhook allowlist:
  -- trim each configured entry, drop empties, trim the callback value.
  if p_integration is null or btrim(p_integration) = '' or v_integration_ids is null
     or not (btrim(p_integration) = any (select btrim(x) from unnest(string_to_array(v_integration_ids, ',')) as x where btrim(x) <> '')) then
    return 'invalid';
  end if;
  -- (1) identical where clause in both lookups: seller + storefront + reference.
  select count(*) into n from public.orders where seller_id = p_seller and source = 'storefront' and left(public_id, 32) = p_ref_prefix;
  if n <> 1 then return 'unknown_order'; end if;
  select * into o from public.orders where seller_id = p_seller and source = 'storefront' and left(public_id, 32) = p_ref_prefix for update;
  expected := round(o.total * 100)::bigint;
  -- fast path under the order row lock: a replay that committed before we got the lock
  if exists (select 1 from public.order_payments where gateway = p_gateway and provider_txn = p_txn) then
    return 'duplicate';
  end if;
  -- (4) named branches of the order-mismatch condition:
  -- v_no_paymob_order: either side is missing the Paymob order id needed to bind payment to order.
  v_no_paymob_order := p_paymob_order is null or o.paymob_order_id is null;
  -- v_conflicting_paymob_order: this order was already tied to a different Paymob order,
  -- or another payment row on this order carries a different non-mismatched Paymob order id.
  v_conflicting_paymob_order := not v_no_paymob_order and (
        o.paymob_order_id <> p_paymob_order
        or exists (select 1 from public.order_payments x where x.order_id = o.id and x.paymob_order_id is not null and x.paymob_order_id <> p_paymob_order and x.outcome <> 'order_mismatch'));
  v_order_mismatch := v_no_paymob_order or v_conflicting_paymob_order;
  if not p_success then
    v_out := 'failed'; v_ret := 'failed';
  elsif p_currency is null or p_currency is distinct from v_cur then
    -- money moved in another currency: the amount in cents cannot be trusted against this order
    v_out := 'currency_mismatch'; v_ret := 'currency_mismatch';
  elsif v_order_mismatch then
    v_out := 'order_mismatch'; v_ret := 'order_mismatch';
  elsif o.review_status = 'rejected' or o.status in ('cancelled', 'returned') then
    v_out := 'order_closed'; v_ret := 'order_closed';
  elsif o.payment_status in ('paid', 'refunded') then
    -- a refunded order is final too: the gateway path may not flip it back to paid, the money is held for review
    v_out := 'duplicate_paid'; v_ret := 'already_paid';
  elsif p_amount_cents is distinct from expected then
    v_out := 'amount_mismatch'; v_ret := 'amount_mismatch';
  else
    v_out := 'paid'; v_ret := 'paid';
  end if;
  insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome, paymob_order_id, integration_id, review_state)
  values (o.id, o.seller_id, p_gateway, p_txn, coalesce(p_amount_cents, 0), v_out, left(p_paymob_order, 40), left(p_integration, 40),
          case when v_out in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch','currency_mismatch') then 'open' end)
  returning id into v_payment_id;
  -- durable notification outbox: written in the same transaction as the exception itself
  if v_out in ('amount_mismatch','duplicate_paid','order_closed','order_mismatch','currency_mismatch') then
    insert into public.payment_exception_notifications (payment_id, seller_id, outcome, amount_cents, provider_txn)
    values (v_payment_id, p_seller, v_out, p_amount_cents, left(p_txn, 64));
  end if;
  if v_out = 'paid' then
    update public.orders set payment_status = 'paid', payment_method = 'other' where id = o.id;
  end if;
  return v_ret;
exception
  -- only the transaction uniqueness race is a clean duplicate; anything else is a data bug
  when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'order_payments_gateway_provider_txn_key' then
      return 'duplicate';
    end if;
    raise;
end;
$function$;
revoke all on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text, text) from public;
grant execute on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean, text, text, text) to service_role;

-- ---- 2: outbox table (must exist before the function above runs in production;
-- declared after the function only so the create-or-replace statement order stays readable) ----
create table if not exists public.payment_exception_notifications (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.order_payments (id) on delete cascade,
  seller_id uuid not null references public.sellers (id) on delete cascade,
  outcome text not null,
  amount_cents bigint not null default 0,
  provider_txn text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table public.payment_exception_notifications enable row level security;
-- no policies: merchants and visitors never see the outbox; service role bypasses RLS.
create index if not exists payment_exception_notifications_pending_idx
  on public.payment_exception_notifications (created_at) where status = 'pending';

-- every notification attempt is recorded: attempts always increments, a successful
-- send closes the row, and a row that exhausts 10 attempts flips to 'failed' (it stays
-- visible on the admin payment-review dashboard, which remains authoritative)
create or replace function public.record_payment_exception_attempt(p_txn text, p_sent boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if p_txn is null or btrim(p_txn) = '' then return; end if;
  update public.payment_exception_notifications
     set attempts = attempts + 1,
         status = case when p_sent then 'sent' when attempts + 1 >= 10 then 'failed' else status end,
         sent_at = case when p_sent then now() else sent_at end
   where provider_txn = p_txn and status = 'pending';
end;
$function$;
revoke all on function public.record_payment_exception_attempt(text, boolean) from public;
grant execute on function public.record_payment_exception_attempt(text, boolean) to service_role;

-- the daily cron retries exceptions whose notification is still pending
create or replace function public.list_pending_payment_exceptions(p_limit int default 20)
 returns table (outcome text, amount_cents bigint, provider_txn text, attempts int)
 language sql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select n.outcome, n.amount_cents, n.provider_txn, n.attempts
    from public.payment_exception_notifications n
   where n.status = 'pending' and n.attempts < 10
   order by n.created_at
   limit greatest(1, least(coalesce(p_limit, 20), 100));
$function$;
revoke all on function public.list_pending_payment_exceptions(int) from public;
grant execute on function public.list_pending_payment_exceptions(int) to service_role;

-- ---- 3: drop the legacy rating overload ----
drop function if exists public.rate_feedback(uuid, smallint);
