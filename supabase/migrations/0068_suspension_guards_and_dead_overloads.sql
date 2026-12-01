-- 0068: bring the repo back in line with production on the suspension freeze, and drop two dead overloads.
-- 0041 promised that the merchant-facing functions raise seller_suspended, but it only created the helper and the
-- restrictive policies. The guards were applied to the live database directly and never captured in a migration, so a
-- database built from migrations (CI freshDb, a restore, a new environment) lets a suspended merchant reopen the store,
-- review orders, request or connect a platform, and advance source steps. This migration restores those guards.

CREATE OR REPLACE FUNCTION public.set_store(p_slug text, p_open boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  slug text := lower(btrim(coalesce(p_slug, '')));
begin
  if public.seller_is_suspended() then raise exception 'seller_suspended'; end if;
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_open is null then raise exception 'invalid_store'; end if;
  if slug = '' then
    if p_open then raise exception 'invalid_store'; end if;
    update public.sellers set store_open = false, updated_at = now() where id = auth.uid();
    return;
  end if;
  if slug !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' or slug ~ '--' or public.reserved_store_slug(slug) then
    raise exception 'invalid_store_slug';
  end if;
  begin
    update public.sellers set store_slug = slug, store_open = p_open, updated_at = now() where id = auth.uid();
  exception when unique_violation then
    raise exception 'store_slug_taken';
  end;
  if not found then raise exception 'seller_not_found'; end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.review_order(p_order_id uuid, p_decision text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  o public.orders%rowtype;
  used integer;
begin
  if public.seller_is_suspended() then raise exception 'seller_suspended'; end if;
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_decision is null or p_decision not in ('accept', 'reject') then raise exception 'invalid_decision'; end if;
  select * into o from public.orders where id = p_order_id and seller_id = auth.uid() for update;
  if not found or o.review_status <> 'pending' then raise exception 'order_not_found'; end if;

  perform set_config('orderly.review', 'on', true);
  if p_decision = 'accept' then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(o.seller_id::text));
    select count(*) into used from public.orders
     where seller_id = o.seller_id and id <> o.id and review_status = 'accepted'
       and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
       and status not in ('cancelled', 'returned');
    if used >= public.free_plan_limit() then
      perform set_config('orderly.review', 'off', true);
      raise exception 'free_plan_limit_reached';
    end if;
    update public.orders set review_status = 'accepted', status = 'confirmed', updated_at = now() where id = o.id;
  else
    update public.orders set review_status = 'rejected', status = 'cancelled', updated_at = now() where id = o.id;
  end if;
  perform set_config('orderly.review', 'off', true);
  return o.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.request_platform(p_name text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid(); nm text := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]+', ' ', 'g'));
begin
  if public.seller_is_suspended() then raise exception 'seller_suspended'; end if;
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
end $function$;

CREATE OR REPLACE FUNCTION public.remove_platform_connection(p_platform text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if public.seller_is_suspended() then raise exception 'seller_suspended'; end if;
  if auth.uid() is null or not exists (select 1 from public.sellers s where s.id = auth.uid()) then raise exception 'not_a_seller' using errcode = '42501'; end if;
  delete from public.platform_pull where seller_id = auth.uid() and platform = p_platform;
  delete from public.platform_connections where seller_id = auth.uid() and platform = p_platform;
end $function$;

CREATE OR REPLACE FUNCTION public.list_platform_pull()
 RETURNS TABLE(platform text, host text, last_sync_at timestamp with time zone, last_status text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select p.platform, p.host, p.last_sync_at, p.last_status from public.platform_pull p where p.seller_id = auth.uid() and auth.uid() is not null and not public.seller_is_suspended();
$function$;

CREATE OR REPLACE FUNCTION public.list_platform_connections()
 RETURNS TABLE(platform text, token text, enabled boolean, last_event_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select c.platform, c.token, c.enabled, c.last_event_at from public.platform_connections c where c.seller_id = auth.uid() and auth.uid() is not null and not public.seller_is_suspended();
$function$;

CREATE OR REPLACE FUNCTION public.save_source_step(p_platform text, p_step integer, p_skipped boolean, p_done boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare uid uuid := auth.uid();
begin
  if public.seller_is_suspended() then raise exception 'seller_suspended'; end if;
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
end $function$;

-- Dead overloads: two signatures with defaults coexist, so any call that omits the trailing argument fails with
-- "function ... is not unique" (verified on the live database). The 3-argument help_admin_reply was superseded by
-- 0052 and the 1-argument google_use_nonce by 0064; nothing calls either.
drop function if exists public.help_admin_reply(uuid, text, text);
drop function if exists public.google_use_nonce(text);
