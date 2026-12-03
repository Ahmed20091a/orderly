-- 0131: keep store_configs.payOptions in lockstep with seller_gateways.enabled, whoever flips it.
-- Before this, re-sealing keys (which disables the gateway via seller_gateways_touch) removed the
-- option only when the app did the re-enable; a SQL re-enable left the storefront without the
-- gateway. Now the sync lives in the database, so app and ops paths stay atomic and identical.
create or replace function public.seller_gateways_sync_pay_options() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  cfg jsonb;
  opts jsonb;
begin
  select c.config into cfg from public.store_configs c where c.seller_id = new.seller_id;
  if not found then
    return null; -- no store config yet: the app creates it, nothing to sync
  end if;
  opts := cfg->'payOptions';
  if jsonb_typeof(opts) <> 'array' then
    opts := '[]'::jsonb;
  end if;
  if new.enabled then
    if not (opts ? new.gateway) then
      opts := opts || to_jsonb(new.gateway);
    end if;
  else
    opts := coalesce(
      (select jsonb_agg(x) from jsonb_array_elements_text(opts) as x where x <> new.gateway),
      '[]'::jsonb
    );
  end if;
  if opts is distinct from (cfg->'payOptions') then
    update public.store_configs set config = jsonb_set(config, '{payOptions}', opts)
    where seller_id = new.seller_id;
  end if;
  return null;
end;
$$;
revoke all on function public.seller_gateways_sync_pay_options() from public, anon, authenticated;

drop trigger if exists seller_gateways_sync_pay_options_upd on public.seller_gateways;
create trigger seller_gateways_sync_pay_options_upd
after update on public.seller_gateways
for each row
when (old.enabled is distinct from new.enabled)
execute function public.seller_gateways_sync_pay_options();

drop trigger if exists seller_gateways_sync_pay_options_ins on public.seller_gateways;
create trigger seller_gateways_sync_pay_options_ins
after insert on public.seller_gateways
for each row
execute function public.seller_gateways_sync_pay_options();

insert into public.schema_migrations (version, name) values
  ('0131', 'gateway_payoptions_sync')
on conflict (version) do nothing;
