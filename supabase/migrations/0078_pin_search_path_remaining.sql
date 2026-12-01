-- 0078: pin search_path on the last nine SECURITY INVOKER helpers (constants and touch triggers).
-- No body changes; every function already referenced only pg_catalog objects or its own row.
alter function public.free_plan_limit_max() set search_path = public, pg_temp;
alter function public.free_plan_limit_min() set search_path = public, pg_temp;
alter function public.jwt_role() set search_path = public, pg_temp;
alter function public.max_order_total() set search_path = public, pg_temp;
alter function public.orders_protect_public_id() set search_path = public, pg_temp;
alter function public.reserved_store_slug(text) set search_path = public, pg_temp;
alter function public.seller_gateways_touch() set search_path = public, pg_temp;
alter function public.store_configs_touch() set search_path = public, pg_temp;
alter function public.touch_updated_at() set search_path = public, pg_temp;
