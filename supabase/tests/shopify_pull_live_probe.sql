-- Live probe against the REAL database functions, wrapped in a transaction that is rolled back (nothing persists, nothing deleted).
-- Usage: psql -f supabase/tests/shopify_pull_live_probe.sql   (needs a seller with a connected Shopify pull; replace :seller)

\set seller '2a858b03-2bea-4613-90bd-122ad2a78b9f'

begin;
-- 1. plan cap: the orders_before_insert trigger raises free_plan_limit_reached when the seller is at the monthly limit;
--    line counts 20/21/50 pass ingest validation, 51 is 'invalid'.
do $$ declare t text; r text; n int; begin
  select token into t from platform_connections where seller_id = :'seller' and platform = 'shopify';
  foreach n in array array[20, 21, 50, 51] loop
    begin
      r := ingest_platform_order(t, 'shopify', 'probe-' || n, '{"name":"probe","phone":"+201001234567","address":"x"}'::jsonb,
        (select jsonb_agg(jsonb_build_object('name', 'x' || i, 'quantity', 1, 'price', 10)) from generate_series(1, n) i), 0, 0);
      raise notice 'lines=% result=%', n, r;
    exception when others then raise notice 'lines=% raised=%', n, sqlerrm; end;
  end loop;
end $$;
-- 2. reconnect keeps the cursor on the same store, resets on another store
select save_platform_pull(:'seller', 'shopify', (select host from platform_pull where seller_id = :'seller'), (select sealed from platform_pull where seller_id = :'seller'));
select 'same-store', since, since_id from platform_pull where seller_id = :'seller';
-- 3. both cursors move in one call
select finish_platform_pull(:'seller', 'shopify', 'ok', now(), 9999999999999);
select 'one-call', since_id from platform_pull where seller_id = :'seller';
-- 4. status plan accepted
update platform_pull set last_status = 'plan' where seller_id = :'seller';
rollback;
