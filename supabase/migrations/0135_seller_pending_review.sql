-- 0135: new sellers start in "pending". They can build their store (products, store settings, gateway keys) right
-- away, but cannot publish it or take orders until an admin activates them (Salla / Zid / Shopify style: build now,
-- go live and take money after review). Existing sellers stay active. Owner decision: 3 Dec 2026, "narrower gate".
--
-- What "pending" means in the database:
--   * seller_is_active() (used by the restrictive freeze policies) now also lets pending through, so the seller can
--     read and edit their own rows. Suspended is still fully frozen.
--   * The permissive write policies that required status='active' for products and store_configs, and for
--     seller_gateways (never enabled=true on insert), accept pending too.
--   * Everything that publishes or takes orders is unchanged and still requires status='active': the public store
--     and product RPCs, submit_store_order, orders insert, capture_lead, quotes, platform connections, and
--     set_gateway_enabled / set_gateway_enabled_verified (so a pending seller cannot enable a payment gateway).
--   * admin_set_seller_status (aal2, audit-logged) accepts 'pending' and is the only way to activate.
--   * Both signup paths (handle_new_user, complete_google_profile) insert status='pending'. The column default stays
--     'active', so older code that inserts without a status still behaves as before.
-- Rollback: update public.sellers set status='active' where status='pending'; then restore the previous bodies.

alter table public.sellers drop constraint if exists sellers_status_check;
alter table public.sellers add constraint sellers_status_check check (status in ('active', 'pending', 'suspended'));

create or replace function public.seller_is_active() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.sellers s where s.id = auth.uid() and s.status in ('active', 'pending'));
$$;

drop policy if exists products_insert_own on public.products;
create policy products_insert_own on public.products for insert to authenticated
  with check (seller_id = auth.uid() and exists (select 1 from public.sellers s where s.id = auth.uid() and s.status in ('active', 'pending')));

drop policy if exists store_configs_insert_own on public.store_configs;
create policy store_configs_insert_own on public.store_configs for insert to authenticated
  with check (seller_id = auth.uid() and exists (select 1 from public.sellers s where s.id = auth.uid() and s.status in ('active', 'pending')));

drop policy if exists store_configs_update_own on public.store_configs;
create policy store_configs_update_own on public.store_configs for update to authenticated
  using (seller_id = auth.uid())
  with check (seller_id = auth.uid() and exists (select 1 from public.sellers s where s.id = auth.uid() and s.status in ('active', 'pending')));

drop policy if exists seller_gateways_insert_own on public.seller_gateways;
create policy seller_gateways_insert_own on public.seller_gateways for insert to authenticated
  with check (seller_id = auth.uid() and enabled = false and exists (select 1 from public.sellers s where s.id = auth.uid() and s.status in ('active', 'pending')));

drop policy if exists seller_gateways_update_own on public.seller_gateways;
create policy seller_gateways_update_own on public.seller_gateways for update to authenticated
  using (seller_id = auth.uid())
  with check (seller_id = auth.uid() and exists (select 1 from public.sellers s where s.id = auth.uid() and s.status in ('active', 'pending')));

create or replace function public.admin_set_seller_status(p_seller_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  perform public.assert_admin_aal2();
  if p_status not in ('active', 'pending', 'suspended') then
    raise exception 'invalid_status';
  end if;
  update public.sellers set status = p_status, updated_at = now() where id = p_seller_id;
  if not found then
    raise exception 'seller_not_found';
  end if;
  insert into public.audit_log (action, actor_id, target_type, target_id, details)
  values ('seller.status_changed', auth.uid(), 'seller', p_seller_id::text,
          jsonb_build_object('status', p_status));
end;
$fn$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  store text;
  owner text;
  phone text;
begin
  -- Google users choose their account type first; nothing is created here for them.
  if coalesce(new.raw_app_meta_data ->> 'provider', 'email') = 'google' then
    return new;
  end if;
  if jsonb_typeof(meta -> 'account_type') = 'string' and meta ->> 'account_type' = 'customer' then
    owner := btrim(regexp_replace(coalesce(case when jsonb_typeof(meta -> 'name') = 'string'
                                                then meta ->> 'name' end, ''), '[[:cntrl:]]', '', 'g'));
    phone := regexp_replace(coalesce(case when jsonb_typeof(meta -> 'phone') = 'string'
                                          then meta ->> 'phone' end, ''), '[^0-9+]', '', 'g');
    insert into public.customers (id, email, name, phone)
    values (new.id, coalesce(new.email, ''), left(owner, 80), left(phone, 20))
    on conflict (id) do nothing;
    return new;
  end if;

  store := btrim(regexp_replace(coalesce(case when jsonb_typeof(meta -> 'store_name') = 'string'
                                              then meta ->> 'store_name' end, ''), '[[:cntrl:]]', '', 'g'));
  if char_length(store) < 2 then
    store := 'متجري';
  end if;
  owner := btrim(regexp_replace(coalesce(case when jsonb_typeof(meta -> 'owner_name') = 'string'
                                              then meta ->> 'owner_name' end, ''), '[[:cntrl:]]', '', 'g'));
  phone := regexp_replace(coalesce(case when jsonb_typeof(meta -> 'phone') = 'string'
                                        then meta ->> 'phone' end, ''), '[^0-9+]', '', 'g');

  insert into public.sellers (id, email, store_name, owner_name, phone, whatsapp, status)
  values (new.id, coalesce(new.email, ''), left(store, 80), left(owner, 80), left(phone, 20), left(phone, 20), 'pending')
  on conflict (id) do nothing;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.complete_google_profile(p_user uuid, p_type text, p_name text, p_phone text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
declare
  u auth.users%rowtype;
  nm text := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', '', 'g'));
  ph text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  if p_type not in ('seller', 'customer') then return 'invalid_type'; end if;
  select * into u from auth.users where id = p_user for update;
  if not found or u.email is null or u.email_confirmed_at is null then return 'not_allowed'; end if;
  if not exists (select 1 from auth.identities i where i.user_id = p_user and i.provider = 'google'
                   and coalesce(i.identity_data ->> 'email_verified', 'false') = 'true') then return 'not_allowed'; end if;
  if public.google_account_state(p_user) <> 'none' then return 'has_profile'; end if;
  if p_type = 'seller' then
    if char_length(nm) < 2 then return 'invalid_name'; end if;
    insert into public.sellers (id, email, store_name, owner_name, phone, whatsapp, status)
    values (p_user, u.email, left(nm, 80), '', left(ph, 20), left(ph, 20), 'pending');
  else
    insert into public.customers (id, email, name, phone) values (p_user, u.email, left(nm, 80), left(ph, 20));
  end if;
  return 'ok';
end;
$function$;

insert into public.schema_migrations (version, name) values
  ('0135', 'seller_pending_review')
on conflict (version) do nothing;
