-- 0025: Google sign-in. A person who arrives through Google gets NO profile automatically: they pick merchant or customer
-- and only then a seller or customer row is made. Rollback: restore handle_new_user from 0007 and drop the two functions.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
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

  insert into public.sellers (id, email, store_name, owner_name, phone, whatsapp)
  values (new.id, coalesce(new.email, ''), left(store, 80), left(owner, 80), left(phone, 20), left(phone, 20))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated, service_role;

create or replace function public.google_account_state(p_user uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.sellers where id = p_user) then 'seller'
    when exists (select 1 from public.customers where id = p_user) then 'customer'
    else 'none' end;
$$;

-- Makes the profile for a Google user. Refuses unless the Google identity says the email is verified,
-- the account has no profile yet and Auth holds the email as confirmed.
create or replace function public.complete_google_profile(p_user uuid, p_type text, p_name text, p_phone text) returns text
language plpgsql security definer set search_path = public, auth, pg_temp as $$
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
    insert into public.sellers (id, email, store_name, owner_name, phone, whatsapp)
    values (p_user, u.email, left(nm, 80), '', left(ph, 20), left(ph, 20));
  else
    insert into public.customers (id, email, name, phone) values (p_user, u.email, left(nm, 80), left(ph, 20));
  end if;
  return 'ok';
end;
$$;

revoke all on function public.google_account_state(uuid) from public, anon, authenticated;
revoke all on function public.complete_google_profile(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.google_account_state(uuid) to service_role;
grant execute on function public.complete_google_profile(uuid, text, text, text) to service_role;
