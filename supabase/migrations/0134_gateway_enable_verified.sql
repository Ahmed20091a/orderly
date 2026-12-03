-- 0134: a gateway can only be turned on after the server has decrypted its sealed keys (ChatGPT round-5/6/7, item D).
-- The sealed column is writable by the seller (the keys travel through the browser once, encrypted by /api/gateways/seal),
-- so the database cannot tell a real AES-GCM blob from junk. Enabling is therefore server-checked: the app reads the
-- sealed value with the service role, unseals it (AES-256-GCM + gateway id as AAD), and calls the function below with the
-- SHA-256 of exactly that value. If the seller re-writes sealed in between, the hash no longer matches and the enable fails.
-- Disabling stays available to the seller through set_gateway_enabled; enabling through it is now refused.
-- Rollback: reverse = recreate set_gateway_enabled from 0132 (restores seller self-enable of non-empty sealed values).

create or replace function public.gateway_sealed_for(p_seller uuid, p_gateway text)
returns text
language sql
security definer
set search_path = public, pg_temp
as $$
  select g.sealed from public.seller_gateways g where g.seller_id = p_seller and g.gateway = p_gateway;
$$;

create or replace function public.set_gateway_enabled_verified(p_seller uuid, p_gateway text, p_enabled boolean, p_sealed_sha256 text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sealed text;
begin
  if p_seller is null then
    raise exception 'not_authenticated';
  end if;
  if not exists (select 1 from public.sellers s where s.id = p_seller and s.status = 'active') then
    raise exception 'forbidden';
  end if;
  select g.sealed into v_sealed from public.seller_gateways g
   where g.seller_id = p_seller and g.gateway = p_gateway;
  if not found then
    raise exception 'gateway_not_found';
  end if;
  if p_enabled then
    if v_sealed is null or length(v_sealed) = 0 then
      raise exception 'gateway_not_sealed';
    end if;
    if p_sealed_sha256 is null
       or encode(sha256(convert_to(v_sealed, 'UTF8')), 'hex') <> lower(p_sealed_sha256) then
      raise exception 'sealed_changed';
    end if;
  end if;
  update public.seller_gateways g set enabled = p_enabled
   where g.seller_id = p_seller and g.gateway = p_gateway;
end;
$$;

revoke all on function public.gateway_sealed_for(uuid, text) from public, anon, authenticated;
grant execute on function public.gateway_sealed_for(uuid, text) to service_role;
revoke all on function public.set_gateway_enabled_verified(uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.set_gateway_enabled_verified(uuid, text, boolean, text) to service_role;

create or replace function public.set_gateway_enabled(p_gateway text, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_seller uuid := auth.uid();
begin
  if v_seller is null then
    raise exception 'not_authenticated';
  end if;
  if not exists (select 1 from public.sellers s where s.id = v_seller and s.status = 'active') then
    raise exception 'forbidden';
  end if;
  if p_enabled then
    raise exception 'enable_requires_server_check';
  end if;
  if not exists (select 1 from public.seller_gateways g where g.seller_id = v_seller and g.gateway = p_gateway) then
    raise exception 'gateway_not_found';
  end if;
  update public.seller_gateways g set enabled = false
   where g.seller_id = v_seller and g.gateway = p_gateway;
end;
$$;

insert into public.schema_migrations (version, name) values
  ('0134', 'gateway_enable_verified')
on conflict (version) do nothing;
