-- Full freeze for a suspended merchant. Until now a suspended account could still read and change its existing
-- products and orders through its own login. From this migration on, the database refuses all of it:
--   * restrictive row level policies on every merchant-owned table (reads and writes alike),
--   * no profile edits on the sellers row (the merchant can still read its own row, so the app can show why),
--   * the merchant-facing database functions raise seller_suspended.
-- The admin keeps full control: admin_set_seller_status is untouched and runs with its own checks, and the
-- service role is not subject to row level security. Reactivating a merchant restores everything at once.

create or replace function public.seller_is_active() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.sellers s where s.id = auth.uid() and s.status = 'active');
$$;
revoke all on function public.seller_is_active() from public, anon;
grant execute on function public.seller_is_active() to authenticated;

-- Used by the merchant-facing functions below. A caller who is not a merchant at all keeps getting the answer
-- those functions already gave (not_a_seller); only a merchant whose account is suspended gets seller_suspended.
create or replace function public.seller_is_suspended() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.sellers s where s.id = auth.uid() and s.status = 'suspended');
$$;
revoke all on function public.seller_is_suspended() from public, anon;
grant execute on function public.seller_is_suspended() to authenticated;

do $$
declare t text;
begin
  foreach t in array array['orders','order_items','products','seller_gateways','leads','store_configs','seller_sources','platform_requests','order_payments'] loop
    execute format('drop policy if exists %I on public.%I', t || '_active_only', t);
    execute format('create policy %I on public.%I as restrictive for all to authenticated using ((select public.seller_is_active())) with check ((select public.seller_is_active()))', t || '_active_only', t);
  end loop;
end $$;

drop policy if exists sellers_update_active_only on public.sellers;
create policy sellers_update_active_only on public.sellers as restrictive for update to authenticated
  using ((select public.seller_is_active())) with check ((select public.seller_is_active()));

-- Merchant-facing definer functions: refuse a suspended caller. The text of each function is taken from the
-- current definition and only one line is added, so nothing else about them changes.
do $$
declare f text; def text; patched text;
begin
  foreach f in array array['set_store','request_platform','remove_platform_connection','review_order','save_source_step'] loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = f;
    if def is null then raise exception 'function % not found', f; end if;
    if def like '%seller_is_suspended%' then continue; end if;
    patched := regexp_replace(def, E'\nbegin\n', E'\nbegin\n  if public.seller_is_suspended() then raise exception ''seller_suspended''; end if;\n');
    if patched = def then raise exception 'could not patch %', f; end if;
    execute patched;
  end loop;
  foreach f in array array['list_platform_connections','list_platform_pull'] loop
    select pg_get_functiondef(p.oid) into def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = f;
    if def is null then raise exception 'function % not found', f; end if;
    if def like '%seller_is_suspended%' then continue; end if;
    patched := replace(def, 'and auth.uid() is not null;', 'and auth.uid() is not null and not public.seller_is_suspended();');
    if patched = def then raise exception 'could not patch %', f; end if;
    execute patched;
  end loop;
end $$;
