-- 0127 Shopify pull: say WHY a pull failed. Four new stored statuses next to the existing ones:
--   throttled (429 / GraphQL THROTTLED), unavailable (402/404/423/5xx: store frozen, locked, gone, or Shopify down),
--   network (timeout, DNS, TLS: no answer), bad_response (not JSON, too large, wrong shape).
-- Both-direction safe: the check only widens, so older code (ok/auth/error/limit/pii/plan) is still accepted. Older code never writes the new values.
-- Run this BEFORE the app version that writes them (the 0117 lesson: a CHECK must widen in the same release as a new status).
-- Rollback: update platform_pull set last_status = 'error' where last_status in ('throttled','unavailable','network','bad_response'); restore the 0120 check.
alter table public.platform_pull drop constraint platform_pull_last_status_check;
alter table public.platform_pull add constraint platform_pull_last_status_check
  check (last_status in ('ok', 'auth', 'error', 'limit', 'pii', 'plan', 'throttled', 'unavailable', 'network', 'bad_response'));
