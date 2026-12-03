-- 0138: default privileges for FUTURE objects created by postgres in public no longer auto-grant to
-- anon/authenticated (and no PUBLIC execute on new functions). Existing objects keep their current, explicit
-- grants — nothing in this migration touches them. Every future migration must GRANT explicitly; a forgotten
-- grant fails loudly (access denied), never opens access. Applied per the maintainer's instruction relaying
-- Ahmed's go-ahead of 2026-12-03 21:17 EET ("do whatever you see right so we get 100 and close"; ChatGPT
-- round-8 residual -1). Rollback: re-grant the same defaults (see docs/evidence/PACK-0138-default-privileges.txt).
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;

insert into public.schema_migrations (version, name) values
  ('0138', 'default_privileges_tighten')
on conflict (version) do nothing;
