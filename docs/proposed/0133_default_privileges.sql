-- PROPOSED, NOT APPLIED (needs Ahmed's go: changes default privilege posture for future objects).
-- Affects only objects created AFTER this runs; no existing table/function/sequence privilege changes.
-- Effect: new tables/functions/sequences created by postgres in public no longer auto-grant to anon/authenticated;
-- every future migration must GRANT explicitly (a forgotten grant fails loudly, never opens access).
-- Rollback: ALTER DEFAULT PRIVILEGES ... GRANT back (same statements inverted). Compatible with the previous deploy.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;
