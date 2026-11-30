-- 0035: the daily pull handles the longest-waiting stores first, so one failing store cannot hold up the others.
create or replace function public.list_due_platform_pulls()
returns table (seller_id uuid, platform text)
language sql security definer set search_path = public, pg_temp stable as $$
  select p.seller_id, p.platform from public.platform_pull p
   where (p.last_sync_at is null or p.last_sync_at < now() - interval '20 hours')
   order by p.last_sync_at nulls first, p.created_at limit 200;
$$;
revoke all on function public.list_due_platform_pulls() from public, anon, authenticated;
grant execute on function public.list_due_platform_pulls() to service_role;
