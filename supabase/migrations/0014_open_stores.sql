-- Public list of stores that opted in (store_open) and are active. Name and slug only.
create or replace function public.list_open_stores(p_limit integer default 60)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', s.store_slug, 'storeName', s.store_name) order by s.created_at desc), '[]'::jsonb)
  from (
    select store_slug, store_name, created_at
      from public.sellers
     where store_open and status = 'active' and store_slug is not null
     order by created_at desc
     limit least(greatest(coalesce(p_limit, 60), 1), 100)
  ) s;
$$;
revoke all on function public.list_open_stores(integer) from public, anon, authenticated;
grant execute on function public.list_open_stores(integer) to service_role;
