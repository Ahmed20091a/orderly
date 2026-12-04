-- Deterministic per-table row counts and SHA-256 checksums.
-- Stable columns: JSONB canonicalizes object key ordering.
-- Stable row order: explicitly use the C collation so production and the
-- restore container produce the same ordering regardless of database locale.
-- audit_log.actor_email is intentionally excluded: its BEFORE INSERT
-- audit_log_sanitize() trigger normalizes that field during restore. The
-- remaining identity/action/target/time columns are the comparison contract.
-- Newline is a safe delimiter because JSON string newlines are escaped.
-- Only counts and hashes are emitted, never row contents.
--
-- Full-table hashing materializes each table's serialized rows in one
-- string_agg value before hashing. This is exact but memory-bound: very large
-- tables can exceed PostgreSQL's practical aggregate-memory limits and make
-- the backup check fail. For larger datasets, replace this with a streaming or
-- chunked deterministic hash design before relying on full-table coverage.
-- Small-table hashes can be vulnerable to offline guessing if exposed.
-- Keep these files inside the age-encrypted bundle and never print/upload them
-- separately. The encrypted artifact is the confidentiality boundary.
--
-- Run with psql -X -v ON_ERROR_STOP=1 -At -F'|'.
-- Requires pgcrypto installed in schema extensions.

SELECT format(
  $query$
    SELECT %L AS table_name,
           count(*)::bigint AS row_count,
           encode(
             extensions.digest(
               coalesce(
                 string_agg(
                   %s::text,
                   E'\n'
                   ORDER BY (%s)::text COLLATE "C"
                 ),
                 ''
               ),
               'sha256'
             ),
             'hex'
           ) AS sha256
    FROM %I.%I AS t;
  $query$,
  n.nspname || '.' || c.relname,
  CASE
    WHEN n.nspname = 'public' AND c.relname = 'audit_log' THEN
      $$jsonb_build_object(
        'id', t.id,
        'action', t.action,
        'actor_id', t.actor_id,
        'target_type', t.target_type,
        'target_id', t.target_id,
        'created_at', t.created_at
      )$$
    ELSE 'to_jsonb(t)'
  END,
  CASE
    WHEN n.nspname = 'public' AND c.relname = 'audit_log' THEN
      $$jsonb_build_object(
        'id', t.id,
        'action', t.action,
        'actor_id', t.actor_id,
        'target_type', t.target_type,
        'target_id', t.target_id,
        'created_at', t.created_at
      )$$
    ELSE 'to_jsonb(t)'
  END,
  n.nspname,
  c.relname
)
FROM pg_class AS c
JOIN pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname IN ('public', 'auth')
  AND c.relkind IN ('r', 'p')
  AND NOT c.relispartition
ORDER BY n.nspname, c.relname
\gexec
