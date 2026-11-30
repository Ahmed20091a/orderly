-- 0028: review round 6 (permission audit of the real database).
-- Trigger functions kept the default EXECUTE for PUBLIC. They cannot be called directly (PostgreSQL refuses
-- trigger functions outside a trigger) and firing a trigger does not check the caller's EXECUTE right, so
-- removing it changes nothing for the app and shrinks the surface to what is really used.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prorettype = 'pg_catalog.trigger'::regtype
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
