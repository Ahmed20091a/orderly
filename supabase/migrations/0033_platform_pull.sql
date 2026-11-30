-- 0033 pull mode: the merchant gives a Shopify store address and an Admin API access token (read orders only).
-- The token is stored sealed and only the server reads it. Orders are pulled on "sync now" and once a day.
-- Rollback (manual): drop the functions below, drop table public.platform_pull.

create table if not exists public.platform_pull (
  seller_id uuid not null references public.sellers (id) on delete cascade,
  platform text not null check (platform = 'shopify'),
  host text not null check (host ~ '^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$'),
  sealed text not null check (char_length(sealed) between 20 and 2000),
  since timestamptz not null default now(),
  last_sync_at timestamptz,
  last_status text check (last_status in ('ok', 'auth', 'error', 'limit')),
  created_at timestamptz not null default now(),
  primary key (seller_id, platform)
);
alter table public.platform_pull enable row level security;
revoke all on public.platform_pull from public, anon, authenticated;

create or replace function public.list_platform_pull()
returns table (platform text, host text, last_sync_at timestamptz, last_status text)
language sql security definer set search_path = public, pg_temp stable as $$
  select p.platform, p.host, p.last_sync_at, p.last_status from public.platform_pull p where p.seller_id = auth.uid() and auth.uid() is not null;
$$;

create or replace function public.save_platform_pull(p_seller uuid, p_platform text, p_host text, p_sealed text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_platform <> 'shopify' or not exists (select 1 from public.sellers s where s.id = p_seller and s.status = 'active') then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  -- ingest needs a connection row; a pull-only one has a web address that no sealed secret can ever match
  insert into public.platform_connections (seller_id, platform, token, sealed)
  values (p_seller, p_platform, replace(gen_random_uuid()::text, '-', ''), 'pull-only-no-webhook-secret-set')
  on conflict (seller_id, platform) do nothing;
  insert into public.platform_pull (seller_id, platform, host, sealed) values (p_seller, p_platform, p_host, p_sealed)
  on conflict (seller_id, platform) do update set host = excluded.host, sealed = excluded.sealed, since = now(), last_status = null;
end $$;

create or replace function public.get_platform_pull(p_seller uuid, p_platform text)
returns jsonb language sql security definer set search_path = public, pg_temp stable as $$
  select jsonb_build_object('token', c.token, 'host', p.host, 'sealed', p.sealed, 'since', p.since)
    from public.platform_pull p
    join public.platform_connections c on c.seller_id = p.seller_id and c.platform = p.platform
    join public.sellers s on s.id = p.seller_id
   where p.seller_id = p_seller and p.platform = p_platform and c.enabled and s.status = 'active';
$$;

create or replace function public.finish_platform_pull(p_seller uuid, p_platform text, p_status text, p_since timestamptz)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.platform_pull
     set last_sync_at = now(), last_status = p_status,
         since = case when p_status = 'ok' and p_since is not null and p_since > since then least(p_since, now()) else since end
   where seller_id = p_seller and platform = p_platform;
end $$;

create or replace function public.list_due_platform_pulls()
returns table (seller_id uuid, platform text)
language sql security definer set search_path = public, pg_temp stable as $$
  select p.seller_id, p.platform from public.platform_pull p
   where (p.last_sync_at is null or p.last_sync_at < now() - interval '20 hours') limit 200;
$$;

-- removing a connection also removes the pulled-orders credentials
create or replace function public.remove_platform_connection(p_platform text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not exists (select 1 from public.sellers s where s.id = auth.uid()) then raise exception 'not_a_seller' using errcode = '42501'; end if;
  delete from public.platform_pull where seller_id = auth.uid() and platform = p_platform;
  delete from public.platform_connections where seller_id = auth.uid() and platform = p_platform;
end $$;

revoke all on function public.list_platform_pull() from public, anon;
revoke all on function public.save_platform_pull(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.get_platform_pull(uuid, text) from public, anon, authenticated;
revoke all on function public.finish_platform_pull(uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.list_due_platform_pulls() from public, anon, authenticated;
revoke all on function public.remove_platform_connection(text) from public, anon;
grant execute on function public.list_platform_pull() to authenticated;
grant execute on function public.remove_platform_connection(text) to authenticated;
grant execute on function public.save_platform_pull(uuid, text, text, text) to service_role;
grant execute on function public.get_platform_pull(uuid, text) to service_role;
grant execute on function public.finish_platform_pull(uuid, text, text, timestamptz) to service_role;
grant execute on function public.list_due_platform_pulls() to service_role;
