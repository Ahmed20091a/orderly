-- audit_order_change() pinned an empty search_path; the repo rule is that every SECURITY DEFINER
-- function lists pg_temp last. The body already uses schema-qualified names, so behaviour is unchanged.
alter function public.audit_order_change() set search_path = pg_catalog, public, pg_temp;
