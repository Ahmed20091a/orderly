-- The pull stores "pii" as its own last_status (a store that hides customer data must not read as "auth").
-- The 0033 check only allowed ok/auth/error/limit, so the pii write was rejected and the status silently
-- kept its previous value. Allow the value the code already sends.
-- Both-direction safe: older code only ever writes ok/auth/error/limit, which the wider check still accepts.
-- Rollback: update platform_pull set last_status = 'auth' where last_status = 'pii'; then restore the 0033 check.
alter table public.platform_pull drop constraint platform_pull_last_status_check;
alter table public.platform_pull add constraint platform_pull_last_status_check
  check (last_status in ('ok', 'auth', 'error', 'limit', 'pii'));
