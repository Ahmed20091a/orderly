-- 0143: one round trip for the dashboard session.
--
-- The dashboard layout ran three or four sequential calls on every request
-- (getUser -> sellers -> admin_access -> customers). Each one is a separate
-- trip to the database, and the function region is far from it. This returns
-- the same facts in a single call. Nothing here changes what the caller may
-- read: the function is security definer but only ever reports the caller's
-- own rows (auth.uid()), and the flags are the same ones admin_access() and
-- the RLS policies already expose.

create or replace function public.session_bundle()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'seller', (
      select jsonb_build_object('store_name', s.store_name, 'status', s.status)
      from public.sellers s
      where s.id = auth.uid()
    ),
    'is_admin', coalesce((public.admin_access() ->> 'admin')::boolean, false),
    'is_customer', exists (select 1 from public.customers c where c.id = auth.uid())
  );
$$;

revoke all on function public.session_bundle() from public, anon;
grant execute on function public.session_bundle() to authenticated;

insert into public.schema_migrations (version, name) values
  ('0143', 'session_bundle')
on conflict (version) do nothing;
