-- Deterministic per-table row counts and SHA-256 checksums.
-- Stable columns: to_jsonb(row) uses canonical JSONB key ordering.
-- Stable row order: canonical JSONB text. Newline is a safe delimiter because
-- JSON string newlines are escaped. The checksum is over the complete ordered
-- row stream. Only counts and hashes are emitted, never row contents.
--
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
                 string_agg(to_jsonb(t)::text, E'\n' ORDER BY to_jsonb(t)::text),
                 ''
               ),
               'sha256'
             ),
             'hex'
           ) AS sha256
    FROM %I.%I AS t;
  $query$,
  n.nspname || '.' || c.relname,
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
