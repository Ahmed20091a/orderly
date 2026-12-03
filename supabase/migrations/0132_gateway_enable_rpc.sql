-- 0132: gateway activation moves server-side (ChatGPT round-4 finding 11.1).
-- Before this, authenticated held UPDATE(enabled) on seller_gateways and the update policy
-- checked only ownership + active seller, so a seller could insert a disabled gateway and
-- self-activate it through the raw PostgREST API, bypassing the app's checks. Now the column
-- grant is gone and the only enable/disable path is set_gateway_enabled, a security-definer
-- function that re-checks authentication, seller status, row existence and sealed keys itself.
-- The re-seal auto-disable (seller_gateways_touch) and the payOptions sync (0131) are
-- unaffected: trigger assignments are not privilege events, and both triggers still fire.

revoke update (enabled) on public.seller_gateways from authenticated;

create or replace function public.set_gateway_enabled(p_gateway text, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_seller uuid := auth.uid();
  v_sealed text;
begin
  if v_seller is null then
    raise exception 'not_authenticated';
  end if;
  if not exists (select 1 from public.sellers s where s.id = v_seller and s.status = 'active') then
    raise exception 'forbidden';
  end if;
  select g.sealed into v_sealed from public.seller_gateways g
   where g.seller_id = v_seller and g.gateway = p_gateway;
  if not found then
    raise exception 'gateway_not_found';
  end if;
  if p_enabled and (v_sealed is null or length(v_sealed) = 0) then
    raise exception 'gateway_not_sealed';
  end if;
  update public.seller_gateways g set enabled = p_enabled
   where g.seller_id = v_seller and g.gateway = p_gateway;
end;
$$;

revoke all on function public.set_gateway_enabled(text, boolean) from public, anon;
grant execute on function public.set_gateway_enabled(text, boolean) to authenticated;

insert into public.schema_migrations (version, name) values
  ('0132', 'gateway_enable_rpc')
on conflict (version) do nothing;
