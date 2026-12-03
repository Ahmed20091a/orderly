-- 0137: set_gateway_enabled_verified locks the gateway row (FOR UPDATE) so the hash check and the enable update are
-- atomic. Same signature, same grants (service_role only), same errors. Rollback: re-apply the 0134 body.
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
  -- FOR UPDATE: the row is locked from the hash check until the enable update, so a concurrent change of the sealed
  -- value waits for this transaction (and the touch trigger then disables the gateway). enabled=true can never be
  -- written over a sealed value other than the one the server verified.
  select g.sealed into v_sealed from public.seller_gateways g
   where g.seller_id = p_seller and g.gateway = p_gateway
   for update;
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

revoke all on function public.set_gateway_enabled_verified(uuid, text, boolean, text) from public, anon, authenticated;
grant execute on function public.set_gateway_enabled_verified(uuid, text, boolean, text) to service_role;

insert into public.schema_migrations (version, name) values
  ('0137', 'gateway_enable_lock')
on conflict (version) do nothing;
