-- Real-database probe of the per-plan order limit. Everything runs inside a transaction that is ROLLED BACK (nothing persists, nothing deleted).
-- Uses the Shopify-connected test seller, which already has more accepted orders this UTC month than the free limit.
\set seller '2a858b03-2bea-4613-90bd-122ad2a78b9f'
begin;
select 'used_this_month', count(*) from orders where seller_id = :'seller' and review_status = 'accepted' and replacement_of is null
   and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' and status not in ('cancelled', 'returned');
select 'free_limit', free_plan_limit(), 'effective_no_plan', seller_monthly_order_limit(:'seller');
do $$ declare t text; r text; used int; lim int; begin
  select token into t from platform_connections where seller_id = :'seller' and platform = 'shopify';
  select count(*) into used from orders where seller_id = :'seller' and review_status = 'accepted' and replacement_of is null
     and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' and status not in ('cancelled', 'returned');
  -- FREE plan: seller is already over the limit, so the next order is refused
  begin
    r := ingest_platform_order(t, 'shopify', 'plan-free', '{"name":"probe","phone":"+201001234567","address":"x"}'::jsonb, '[{"name":"x","quantity":1,"price":10}]'::jsonb, 0, 0);
    raise notice 'FREE plan: result=%', r;
  exception when others then raise notice 'FREE plan at limit: raised=%', sqlerrm; end;
  -- PAID plan with limit = used + 1: ONE order before the limit is accepted, the next (AT the limit) is refused
  insert into seller_plans (seller_id, monthly_limit, expires_at) values (:'seller', used + 1, null)
    on conflict (seller_id) do update set monthly_limit = excluded.monthly_limit, expires_at = null;
  raise notice 'PAID effective limit=% (used=%)', seller_monthly_order_limit(:'seller'), used;
  begin
    r := ingest_platform_order(t, 'shopify', 'plan-paid-1', '{"name":"probe","phone":"+201001234567","address":"x"}'::jsonb, '[{"name":"x","quantity":1,"price":10}]'::jsonb, 0, 0);
    raise notice 'PAID one before limit: result=%', r;
  exception when others then raise notice 'PAID one before limit: raised=%', sqlerrm; end;
  begin
    r := ingest_platform_order(t, 'shopify', 'plan-paid-2', '{"name":"probe","phone":"+201001234567","address":"x"}'::jsonb, '[{"name":"x","quantity":1,"price":10}]'::jsonb, 0, 0);
    raise notice 'PAID at limit: result=%', r;
  exception when others then raise notice 'PAID at limit: raised=%', sqlerrm; end;
  -- EXPIRED paid plan falls back to the free limit
  update seller_plans set expires_at = now() - interval '1 day' where seller_id = :'seller';
  raise notice 'EXPIRED plan effective limit=% (free=%)', seller_monthly_order_limit(:'seller'), free_plan_limit();
end $$;
rollback;
select 'orders_after_rollback', count(*) from orders where seller_id = :'seller';
