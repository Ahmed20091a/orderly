-- 0009: the order trigger builds the tracking code with pgcrypto. On the hosted database the extension
-- lives in the "extensions" schema, which a function pinned to search_path = public cannot see, so every
-- order insert failed there. Pin the schema list so it resolves in both layouts.
alter function public.orders_before_insert() set search_path = public, extensions, pg_temp;
