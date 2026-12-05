-- FIX-03: settle the actor-less rows (security item 10). READ-ONLY queries.
--
-- Run by the OWNER ONLY, on the production database, after reviewing this file.
-- These are SELECTs only; they change nothing.
--
-- How to run (connection string in an env var, never written in a file):
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/security-10-fix03-prod-queries.sql
--
-- Rows to settle (from the reviewers' read-only production check, 2026-12-05):
--   1. order.deleted, order id 241, 2026-12-05 12:15 UTC, merchant 664a1137's
--      own store, total 0, status new.
--      Expected: exactly one audit row, action='order.deleted',
--      target_id='241', actor_id NULL, details total 0, status 'new'.
--   2-4. order.deleted, order ids 162, 163, 164, 2026-12-02.
--      Expected: one audit row each, actor_id NULL.
--   5. auth.signin, 2026-12-03 17:38.
--      Expected: the sign-in audit row at that time, actor_id NULL
--      (failed sign-in, null by design — to be confirmed by the row itself).
-- Record the result for EACH row (id, time, actor_id) in the pack. If any row
-- differs (actor non-null, or missing), record that literally instead of
-- forcing a match. The order.deleted rows are actor-less by design
-- (service_role / cascade deletions have no user actor); inventing an actor
-- for them would be fabrication.
--
-- If this file cannot be run (no direct production session available), record
-- FIX-03 as NOT RUNNABLE for exactly that reason; do not claim the rows are
-- settled from anything else.

-- 1-4. the four order.deleted rows.
select id, action, actor_id, target_type, target_id, details, created_at
from public.audit_log
where action = 'order.deleted' and target_id in ('241', '162', '163', '164')
order by created_at;

-- 5a. the auth.signin row, by action name and time window.
select id, action, actor_id, target_type, target_id, details, created_at
from public.audit_log
where action = 'auth.signin'
  and created_at >= '2026-12-03 17:30:00+00'
  and created_at < '2026-12-03 17:45:00+00'
order by created_at;

-- 5b. the same time window, any action (robust if the action name differs).
select id, action, actor_id, target_type, target_id, details, created_at
from public.audit_log
where created_at >= '2026-12-03 17:30:00+00'
  and created_at < '2026-12-03 17:45:00+00'
order by created_at;
