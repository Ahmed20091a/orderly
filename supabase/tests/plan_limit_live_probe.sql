-- Real-database probe of the per-plan order limit and the Shopify ingest limits.
-- Runs inside a transaction that is ROLLED BACK (nothing persists, nothing deleted). Every outcome is ASSERTED: the script raises
-- an exception (and psql stops with ON_ERROR_STOP) if any outcome differs from what is expected.
-- Usage: psql -v ON_ERROR_STOP=1 -v seller=<seller uuid> -f supabase/tests/plan_limit_live_probe.sql
-- The seller must have a connected Shopify pull and at least as many accepted orders this UTC month as the free limit.
-- psql does not substitute :variables inside $$ bodies, so the seller id is passed in through a transaction-local setting.
begin;
select set_config('probe.seller', :'seller', true);
do $$
declare
  s uuid := current_setting('probe.seller')::uuid;
  t text; r text; used int; free int; n int; ok boolean;
  cust jsonb := '{"name":"probe","phone":"+201001234567","address":"x"}'::jsonb;
  one jsonb := '[{"name":"x","quantity":1,"price":10}]'::jsonb;
begin
  select token into t from platform_connections where seller_id = s and platform = 'shopify';
  if t is null then raise exception 'PROBE SETUP: seller has no shopify connection'; end if;
  select count(*) into used from orders where seller_id = s and review_status = 'accepted' and replacement_of is null
     and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC' and status not in ('cancelled', 'returned');
  free := free_plan_limit();
  if used < free then raise exception 'PROBE SETUP: seller is not at the free limit (used %, free %)', used, free; end if;
  if seller_monthly_order_limit(s) <> free then raise exception 'FAIL: effective limit without a plan should be the free limit'; end if;

  -- FREE plan at the limit: refused with free_plan_limit_reached
  ok := false;
  begin r := ingest_platform_order(t, 'shopify', 'probe-free', cust, one, 0, 0);
  exception when others then ok := (sqlerrm = 'free_plan_limit_reached'); end;
  if not ok then raise exception 'FAIL: free plan at limit must raise free_plan_limit_reached (got %)', r; end if;
  raise notice 'PASS free plan at limit raises free_plan_limit_reached';

  -- PAID plan with limit = used + 1
  insert into seller_plans (seller_id, monthly_limit, expires_at) values (s, used + 1, null)
    on conflict (seller_id) do update set monthly_limit = excluded.monthly_limit, expires_at = null;
  if seller_monthly_order_limit(s) <> used + 1 then raise exception 'FAIL: paid effective limit'; end if;
  r := ingest_platform_order(t, 'shopify', 'probe-paid-1', cust, one, 0, 0);
  if r <> 'created' then raise exception 'FAIL: one order BEFORE the paid limit must be created (got %)', r; end if;
  raise notice 'PASS paid plan: one before the limit is created';
  ok := false;
  begin r := ingest_platform_order(t, 'shopify', 'probe-paid-2', cust, one, 0, 0);
  exception when others then ok := (sqlerrm = 'free_plan_limit_reached'); end;
  if not ok then raise exception 'FAIL: paid plan AT the limit must raise free_plan_limit_reached (got %)', r; end if;
  raise notice 'PASS paid plan at the limit raises free_plan_limit_reached';

  -- EXPIRED paid plan falls back to the free limit
  update seller_plans set expires_at = now() - interval '1 day' where seller_id = s;
  if seller_monthly_order_limit(s) <> free then raise exception 'FAIL: expired plan must fall back to the free limit'; end if;
  raise notice 'PASS expired plan falls back to the free limit';

  -- LINE COUNTS: 20, 21 and 50 lines pass validation (stopped only by the plan cap), 51 lines is invalid
  foreach n in array array[20, 21, 50] loop
    ok := false;
    begin r := ingest_platform_order(t, 'shopify', 'probe-lines-' || n, cust,
        (select jsonb_agg(jsonb_build_object('name', 'x' || i, 'quantity', 1, 'price', 10)) from generate_series(1, n) i), 0, 0);
    exception when others then ok := (sqlerrm = 'free_plan_limit_reached'); end;
    if not ok then raise exception 'FAIL: % lines must pass validation and reach the plan cap (got %)', n, r; end if;
  end loop;
  r := ingest_platform_order(t, 'shopify', 'probe-lines-51', cust,
        (select jsonb_agg(jsonb_build_object('name', 'x' || i, 'quantity', 1, 'price', 10)) from generate_series(1, 51) i), 0, 0);
  if r <> 'invalid' then raise exception 'FAIL: 51 lines must be invalid (got %)', r; end if;
  raise notice 'PASS line counts 20/21/50 accepted by validation, 51 invalid';
end $$;
rollback;
