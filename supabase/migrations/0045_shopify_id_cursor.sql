-- 0045 Shopify pull: second cursor by order id, so a burst of more than one run holds that shares a single second can still move forward.
-- Additive: one new column with a default, one function body extended (same signature), one new service-only function.
-- Rollback (manual): drop function public.advance_platform_pull_cursor(uuid, text, bigint); alter table public.platform_pull drop column since_id; restore get_platform_pull from 0033.

alter table public.platform_pull add column if not exists since_id bigint not null default 0 check (since_id >= 0);

create or replace function public.get_platform_pull(p_seller uuid, p_platform text)
returns jsonb language sql security definer set search_path = public, pg_temp stable as $$
  select jsonb_build_object('token', c.token, 'host', p.host, 'sealed', p.sealed, 'since', p.since, 'since_id', p.since_id)
    from public.platform_pull p
    join public.platform_connections c on c.seller_id = p.seller_id and c.platform = p.platform
    join public.sellers s on s.id = p.seller_id
   where p.seller_id = p_seller and p.platform = p_platform and c.enabled and s.status = 'active';
$$;

create or replace function public.advance_platform_pull_cursor(p_seller uuid, p_platform text, p_id bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_id is null or p_id < 0 then raise exception 'invalid_cursor' using errcode = '22023'; end if;
  update public.platform_pull set since_id = greatest(since_id, p_id) where seller_id = p_seller and platform = p_platform;
end $$;

revoke all on function public.get_platform_pull(uuid, text) from public, anon, authenticated;
revoke all on function public.advance_platform_pull_cursor(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.get_platform_pull(uuid, text) to service_role;
grant execute on function public.advance_platform_pull_cursor(uuid, text, bigint) to service_role;
