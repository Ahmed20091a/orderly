-- New functions must not be executable by everyone. PostgreSQL gives EXECUTE to PUBLIC on every new function, and a
-- schema-level default ("in schema public") can only add rights, never take PUBLIC's away, so the existing public-schema
-- default for postgres never removed it. This is the global form: functions created by the migration role from now on
-- carry no PUBLIC execute, so anon and signed-in users get EXECUTE only from an explicit grant. Existing functions are
-- not touched (each already has its own explicit revoke and grant, checked by the ACL audit). Rollback (manual):
--   alter default privileges for role postgres grant execute on functions to public;
alter default privileges for role postgres revoke execute on functions from public;
