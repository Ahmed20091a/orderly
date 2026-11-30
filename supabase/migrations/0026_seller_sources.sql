-- Stage A of "where do your orders come from": the merchant's chosen order source and
-- "other platform" requests. No external API is called by anything here.

create table if not exists public.seller_sources (
  seller_id uuid primary key references public.sellers (id) on delete cascade,
  platform text not null default 'unset' check (platform in ('unset','shopify','woocommerce','easyorders','qumra','other','social')),
  step smallint not null default 1 check (step between 1 and 4),
  skipped boolean not null default false,
  done boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_requests (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.sellers (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 60),
  created_at timestamptz not null default now()
);
create index if not exists platform_requests_seller_idx on public.platform_requests (seller_id, created_at desc);
create index if not exists platform_requests_created_idx on public.platform_requests (created_at);

alter table public.seller_sources enable row level security;
alter table public.platform_requests enable row level security;

drop policy if exists seller_sources_select_own on public.seller_sources;
create policy seller_sources_select_own on public.seller_sources for select to authenticated using (seller_id = auth.uid());
drop policy if exists platform_requests_select_own on public.platform_requests;
create policy platform_requests_select_own on public.platform_requests for select to authenticated using (seller_id = auth.uid());

-- no direct insert, update or delete for clients: everything goes through the functions below
revoke all on public.seller_sources from anon, authenticated;
revoke all on public.platform_requests from anon, authenticated;
grant select on public.seller_sources to authenticated;
grant select on public.platform_requests to authenticated;

create or replace function public.save_source_step(p_platform text, p_step int, p_skipped boolean, p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from public.sellers s where s.id = uid) then
    raise exception 'not_a_seller' using errcode = '42501';
  end if;
  if p_platform not in ('unset','shopify','woocommerce','easyorders','qumra','other','social') or p_step not between 1 and 4 then
    raise exception 'bad_input' using errcode = '22023';
  end if;
  insert into public.seller_sources (seller_id, platform, step, skipped, done)
  values (uid, p_platform, p_step, coalesce(p_skipped, false), coalesce(p_done, false))
  on conflict (seller_id) do update
    set platform = excluded.platform, step = excluded.step, skipped = excluded.skipped, done = excluded.done, updated_at = now();
end $$;

-- 3 requests per seller per day and 20 in total; names are trimmed and flattened
create or replace function public.request_platform(p_name text)
returns text language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); nm text := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]+', ' ', 'g'));
begin
  if uid is null or not exists (select 1 from public.sellers s where s.id = uid) then
    raise exception 'not_a_seller' using errcode = '42501';
  end if;
  -- one request at a time per seller, so two parallel calls cannot both read the old count
  perform pg_advisory_xact_lock(hashtextextended('platform_request:' || uid::text, 0));
  delete from public.platform_requests where created_at < now() - interval '90 days';
  if char_length(nm) not between 2 and 60 then return 'bad_name'; end if;
  if (select count(*) from public.platform_requests r where r.seller_id = uid and r.created_at > now() - interval '1 day') >= 3 then return 'rate_limited'; end if;
  if (select count(*) from public.platform_requests r where r.seller_id = uid) >= 20 then return 'rate_limited'; end if;
  insert into public.platform_requests (seller_id, name) values (uid, nm);
  return 'ok';
end $$;

revoke all on function public.save_source_step(text, int, boolean, boolean) from public, anon;
revoke all on function public.request_platform(text) from public, anon;
grant execute on function public.save_source_step(text, int, boolean, boolean) to authenticated;
grant execute on function public.request_platform(text) to authenticated;

-- retention: requests older than 90 days are removed by the daily job
create or replace function public.purge_platform_requests()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.platform_requests where created_at < now() - interval '90 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.purge_platform_requests() from public, anon, authenticated;
grant execute on function public.purge_platform_requests() to service_role;
