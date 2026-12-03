-- 0136: a pending seller who tries to create an order gets a dedicated 'seller_pending' error (was seller_suspended).
-- Behaviour is unchanged: the insert is still refused. Only the error name differs, so the app can say "under review".
-- Rollback: restore the previous body (single raise of seller_suspended for any non-active status).
CREATE OR REPLACE FUNCTION public.orders_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  seller_status text;
  used integer;
  limit_count integer;
begin
  select status into seller_status from public.sellers where id = new.seller_id;
  if seller_status is null then raise exception 'seller_not_found'; end if;
  if seller_status = 'pending' then raise exception 'seller_pending'; end if;
  if seller_status <> 'active' then raise exception 'seller_suspended'; end if;
  if coalesce((select (value ->> 'maintenanceMode')::boolean
                 from public.platform_settings where key = 'platform'), false) then
    raise exception 'maintenance_mode';
  end if;

  if new.review_status = 'accepted' and new.replacement_of is null then
    perform pg_advisory_xact_lock(hashtext('orderly:orders'), hashtext(new.seller_id::text));
    limit_count := public.seller_monthly_order_limit(new.seller_id);
    select count(*) into used from public.orders
     where seller_id = new.seller_id and review_status = 'accepted'
       and replacement_of is null
       and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC'
       and status not in ('cancelled', 'returned');
    if new.status not in ('cancelled', 'returned') and used >= limit_count then
      raise exception 'free_plan_limit_reached';
    end if;
  end if;

  new.public_id := encode(gen_random_bytes(24), 'hex');
  return new;
end;
$function$;

insert into public.schema_migrations (version, name) values
  ('0136', 'orders_pending_error')
on conflict (version) do nothing;
