-- New tables created by the migration role used to give anon and authenticated TRUNCATE, REFERENCES, TRIGGER (and MAINTAIN
-- where the server has it) automatically. Existing tables were fixed in 0037; this closes the same door for future ones.
do $$
declare r text;
begin
  for r in select rolname from pg_roles where rolname in ('postgres') loop
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('alter default privileges for role %I in schema public revoke truncate, references, trigger on tables from anon, authenticated', r);
    end if;
  end loop;
  begin
    execute 'alter default privileges for role postgres in schema public revoke maintain on tables from anon, authenticated';
  exception when others then null; -- servers before PostgreSQL 17 have no MAINTAIN
  end;
  begin
    execute 'revoke maintain on all tables in schema public from anon, authenticated';
  exception when others then null;
  end;
end $$;
