-- A store is listed only when it is open, active and has at least one active product.
create or replace function public.list_open_stores(p_limit integer default 60)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', s.store_slug, 'storeName', s.store_name) order by s.created_at desc), '[]'::jsonb)
  from (
    select sl.store_slug, sl.store_name, sl.created_at
      from public.sellers sl
     where sl.store_open and sl.status = 'active' and sl.store_slug is not null
       and exists (select 1 from public.products p where p.seller_id = sl.id and p.active)
     order by sl.created_at desc
     limit least(greatest(coalesce(p_limit, 60), 1), 100)
  ) s;
$$;
revoke all on function public.list_open_stores(integer) from public, anon, authenticated;
grant execute on function public.list_open_stores(integer) to service_role;
