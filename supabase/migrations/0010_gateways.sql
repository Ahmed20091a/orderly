-- Online payment gateways. Each seller stores their own keys; secret keys are sealed by the server
-- before they reach the database and are never readable by the browser.

create table if not exists public.seller_gateways (
  seller_id uuid not null references public.sellers (id) on delete cascade,
  gateway text not null check (gateway in ('paymob')),
  enabled boolean not null default false,
  mode text not null default 'test' check (mode in ('test', 'live')),
  fields jsonb not null default '{}'::jsonb check (jsonb_typeof(fields) = 'object' and octet_length(fields::text) <= 2000),
  sealed text not null check (char_length(sealed) between 20 and 4000),
  updated_at timestamptz not null default now(),
  primary key (seller_id, gateway)
);
alter table public.seller_gateways enable row level security;

drop policy if exists seller_gateways_select_own on public.seller_gateways;
create policy seller_gateways_select_own on public.seller_gateways for select to authenticated using (seller_id = auth.uid());
drop policy if exists seller_gateways_insert_own on public.seller_gateways;
create policy seller_gateways_insert_own on public.seller_gateways for insert to authenticated
  with check (seller_id = auth.uid() and enabled = false and exists (select 1 from public.sellers s where s.id = auth.uid() and s.status = 'active'));
drop policy if exists seller_gateways_update_own on public.seller_gateways;
create policy seller_gateways_update_own on public.seller_gateways for update to authenticated
  using (seller_id = auth.uid())
  with check (seller_id = auth.uid() and exists (select 1 from public.sellers s where s.id = auth.uid() and s.status = 'active'));
drop policy if exists seller_gateways_delete_own on public.seller_gateways;
create policy seller_gateways_delete_own on public.seller_gateways for delete to authenticated using (seller_id = auth.uid());

revoke all on public.seller_gateways from anon, authenticated;
-- the sealed column is write-only for the browser
grant select (seller_id, gateway, enabled, mode, fields, updated_at) on public.seller_gateways to authenticated;
grant insert (seller_id, gateway, enabled, mode, fields, sealed) on public.seller_gateways to authenticated;
grant update (enabled, mode, fields, sealed) on public.seller_gateways to authenticated;
grant delete on public.seller_gateways to authenticated;
grant all on public.seller_gateways to service_role;

create or replace function public.seller_gateways_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  -- changing keys or mode switches the gateway off until the seller turns it on again
  if (new.sealed is distinct from old.sealed or new.mode is distinct from old.mode) and new.enabled = old.enabled then
    new.enabled := false;
  end if;
  return new;
end;
$$;
drop trigger if exists seller_gateways_touch_trg on public.seller_gateways;
create trigger seller_gateways_touch_trg before update on public.seller_gateways
for each row execute function public.seller_gateways_touch();

-- One row per payment attempt and per provider transaction.
create table if not exists public.order_payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  seller_id uuid not null references public.sellers (id) on delete cascade,
  gateway text not null,
  provider_txn text not null,
  amount_cents bigint not null check (amount_cents >= 0),
  outcome text not null check (outcome in ('paid', 'amount_mismatch', 'failed')),
  created_at timestamptz not null default now(),
  unique (gateway, provider_txn)
);
alter table public.order_payments enable row level security;
revoke all on public.order_payments from anon, authenticated;
grant select on public.order_payments to authenticated;
drop policy if exists order_payments_select_own on public.order_payments;
create policy order_payments_select_own on public.order_payments for select to authenticated using (seller_id = auth.uid());
grant all on public.order_payments to service_role;

-- Checkout start: the amount is read from the order itself, never from the request.
create or replace function public.prepare_gateway_checkout(p_public_id text, p_gateway text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders%rowtype;
  g public.seller_gateways%rowtype;
begin
  if p_public_id is null or p_public_id !~ '^[0-9a-f]{48}$' then raise exception 'invalid_order'; end if;
  select * into o from public.orders where public_id = p_public_id and source = 'storefront';
  if not found then raise exception 'invalid_order'; end if;
  if o.payment_status <> 'paid' and o.status in ('cancelled', 'returned') then raise exception 'invalid_order'; end if;
  if o.payment_status = 'paid' then raise exception 'already_paid'; end if;
  if o.created_at < now() - interval '2 hours' then raise exception 'invalid_order'; end if;
  select * into g from public.seller_gateways where seller_id = o.seller_id and gateway = p_gateway and enabled;
  if not found then raise exception 'gateway_unavailable'; end if;
  if o.total < 1 then raise exception 'invalid_order'; end if;
  update public.orders set payment_method = 'other' where id = o.id and payment_method <> 'other';
  return jsonb_build_object('seller_id', o.seller_id, 'amount_cents', round(o.total * 100)::bigint,
                            'mode', g.mode, 'fields', g.fields, 'sealed', g.sealed,
                            'customer_name', o.customer_name, 'customer_phone', o.customer_phone);
end;
$$;

-- Webhook: the seller's keys, to verify the signature.
create or replace function public.get_gateway_for_webhook(p_seller uuid, p_gateway text)
returns jsonb
language sql security definer set search_path = public, pg_temp stable as $$
  select jsonb_build_object('mode', g.mode, 'fields', g.fields, 'sealed', g.sealed)
    from public.seller_gateways g where g.seller_id = p_seller and g.gateway = p_gateway;
$$;

-- Webhook: record a verified provider result. Amount is compared with the order total in the database.
create or replace function public.record_gateway_payment(p_seller uuid, p_gateway text, p_ref_prefix text, p_txn text, p_amount_cents bigint, p_success boolean)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders%rowtype;
  expected bigint;
  n int;
begin
  if p_ref_prefix is null or p_ref_prefix !~ '^[0-9a-f]{32}$' or p_txn is null or char_length(p_txn) > 64 then
    return 'invalid';
  end if;
  select count(*) into n from public.orders where seller_id = p_seller and left(public_id, 32) = p_ref_prefix;
  if n <> 1 then return 'unknown_order'; end if;
  select * into o from public.orders where seller_id = p_seller and left(public_id, 32) = p_ref_prefix for update;
  expected := round(o.total * 100)::bigint;
  if exists (select 1 from public.order_payments where gateway = p_gateway and provider_txn = p_txn) then
    return 'duplicate';
  end if;
  if not p_success then
    insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
    values (o.id, o.seller_id, p_gateway, p_txn, coalesce(p_amount_cents, 0), 'failed');
    return 'failed';
  end if;
  if p_amount_cents is distinct from expected then
    insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
    values (o.id, o.seller_id, p_gateway, p_txn, coalesce(p_amount_cents, 0), 'amount_mismatch');
    return 'amount_mismatch';
  end if;
  insert into public.order_payments (order_id, seller_id, gateway, provider_txn, amount_cents, outcome)
  values (o.id, o.seller_id, p_gateway, p_txn, p_amount_cents, 'paid');
  update public.orders set payment_status = 'paid', payment_method = 'other' where id = o.id;
  return 'paid';
end;
$$;

revoke all on function public.prepare_gateway_checkout(text, text) from public, anon, authenticated;
revoke all on function public.get_gateway_for_webhook(uuid, text) from public, anon, authenticated;
revoke all on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.prepare_gateway_checkout(text, text) to service_role;
grant execute on function public.get_gateway_for_webhook(uuid, text) to service_role;
grant execute on function public.record_gateway_payment(uuid, text, text, text, bigint, boolean) to service_role;
