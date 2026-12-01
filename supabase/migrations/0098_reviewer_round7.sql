-- 0098: reviewer round 7 — outbox bounded backoff + dead-letter alerting.
-- 1) Bounded exponential backoff between notification retries: a failed send
--    schedules next_attempt_at (5m, 10m, 20m, ... capped at 24h); the 10th
--    failure flips the row to 'failed' (dead letter).
-- 2) Dead-letter alerting: claim_failed_payment_exceptions atomically stamps
--    alerted_at and returns each dead-lettered row once, so the owner gets
--    exactly one alert per row that exhausted every retry.
-- 3) list_pending_payment_exceptions now honors next_attempt_at, so a row in
--    its backoff window is not retried early. The retry pool is drained by the
--    daily cron and opportunistically on every live Paymob webhook call (the
--    hosting plan's one-cron-run-a-day limit makes the daily schedule a floor,
--    not the only retry opportunity).

alter table public.payment_exception_notifications
  add column if not exists next_attempt_at timestamptz,
  add column if not exists alerted_at timestamptz;

create index if not exists payment_exception_notifications_due_idx
  on public.payment_exception_notifications (next_attempt_at) where status = 'pending';

-- every attempt is recorded: attempts always increments, a successful send
-- closes the row, a failed send schedules the next attempt with bounded
-- exponential backoff, and the 10th failure flips the row to 'failed'
create or replace function public.record_payment_exception_attempt(p_txn text, p_sent boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if p_txn is null or btrim(p_txn) = '' then return; end if;
  update public.payment_exception_notifications
     set attempts = attempts + 1,
         status = case when p_sent then 'sent' when attempts + 1 >= 10 then 'failed' else status end,
         sent_at = case when p_sent then now() else sent_at end,
         next_attempt_at = case
           when p_sent or attempts + 1 >= 10 then null
           else now() + interval '1 minute' * least(5 * pow(2::float8, attempts), 1440::float8)
         end
   where provider_txn = p_txn and status = 'pending';
end;
$function$;
revoke all on function public.record_payment_exception_attempt(text, boolean) from public;
grant execute on function public.record_payment_exception_attempt(text, boolean) to service_role;

-- retry pool: pending rows inside their backoff window are not due yet
create or replace function public.list_pending_payment_exceptions(p_limit int default 20)
 returns table (outcome text, amount_cents bigint, provider_txn text, attempts int)
 language sql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select n.outcome, n.amount_cents, n.provider_txn, n.attempts
    from public.payment_exception_notifications n
   where n.status = 'pending' and n.attempts < 10
     and (n.next_attempt_at is null or n.next_attempt_at <= now())
   order by n.created_at
   limit greatest(1, least(coalesce(p_limit, 20), 100));
$function$;
revoke all on function public.list_pending_payment_exceptions(int) from public;
grant execute on function public.list_pending_payment_exceptions(int) to service_role;

-- dead-letter alerts: returns each 'failed' row exactly once (alerted_at is
-- stamped atomically, skip locked, so concurrent drainers cannot double-alert)
create or replace function public.claim_failed_payment_exceptions(p_limit int default 20)
 returns table (outcome text, amount_cents bigint, provider_txn text, attempts int)
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  return query
  with due as (
    select n.id
      from public.payment_exception_notifications n
     where n.status = 'failed' and n.alerted_at is null
     order by n.created_at
     limit greatest(1, least(coalesce(p_limit, 20), 100))
     for update skip locked
  )
  update public.payment_exception_notifications n
     set alerted_at = now()
    from due
   where n.id = due.id
  returning n.outcome, n.amount_cents, n.provider_txn, n.attempts;
end;
$function$;
revoke all on function public.claim_failed_payment_exceptions(int) from public;
grant execute on function public.claim_failed_payment_exceptions(int) to service_role;
