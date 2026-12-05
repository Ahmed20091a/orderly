select 'tables', count(*) from pg_tables where schemaname='public';
select 'rls_enabled', count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity;
select 'policies', count(*) from pg_policies where schemaname='public';
select 'triggers', count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal;
select 'functions', count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public';
select 'indexes', count(*) from pg_indexes where schemaname='public';
select 'constraints', count(*) from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='public';
select 'order_refunds_triggers', string_agg(tgname,',' order by tgname COLLATE "C") from pg_trigger where tgrelid='public.order_refunds'::regclass and not tgisinternal;
select 'order_refunds_rows', count(*) from public.order_refunds;
-- Dense ordinals: a dropped column leaves a gap in ordinal_position on the
-- source (e.g. 1,2,3,5) that a fresh restore does not reproduce (1,2,3,4).
-- row_number() makes the fingerprint gap-independent on both sides.
select 'schema_md5',
       md5(
         coalesce(
           string_agg(
             table_name || '.' ||
             dense_ordinal::text || '.' ||
             column_name || ':' ||
             data_type || ':' ||
             is_nullable || ':' ||
             coalesce(column_default, '') || ':' ||
             is_identity || ':' ||
             is_generated,
             ','
             ORDER BY table_name COLLATE "C",
                      dense_ordinal
           ),
           ''
         )
       )
from (
  select *,
         row_number() OVER (
           PARTITION BY table_name
           ORDER BY ordinal_position
         ) AS dense_ordinal
  from information_schema.columns
  where table_schema = 'public'
) AS cols;
