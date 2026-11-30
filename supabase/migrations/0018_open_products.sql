-- Public product discovery: only name, price, currency and the owning store's name and slug leave the database.
create or replace function public.list_open_products(p_q text default null, p_limit integer default 48)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'name', r.name, 'price', r.price, 'currency', r.currency,
           'storeSlug', r.store_slug, 'storeName', r.store_name) order by r.created_at desc), '[]'::jsonb)
  from (
    select p.name, p.price, sl.currency, sl.store_slug, sl.store_name, p.created_at
      from public.products p
      join public.sellers sl on sl.id = p.seller_id
     where p.active and sl.store_open and sl.status = 'active' and sl.store_slug is not null
       and (nullif(btrim(p_q), '') is null
            or p.name ilike '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%'
            or sl.store_name ilike '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%')
     order by p.created_at desc
     limit least(greatest(coalesce(p_limit, 48), 1), 60)
  ) r;
$$;
revoke all on function public.list_open_products(text, integer) from public, anon, authenticated;
grant execute on function public.list_open_products(text, integer) to service_role;
