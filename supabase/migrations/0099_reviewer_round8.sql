-- Reviewer round 8 (ChatGPT items 1 and 3):
-- 1) Dead-letter alerts are marked ONLY after a confirmed send.
--    claim_failed_payment_exceptions no longer stamps alerted_at up front; it takes
--    a 5-minute claim lease (alert_next_attempt_at) so concurrent drains cannot
--    double-send, and the caller writes the real outcome back through
--    mark_payment_exception_alert: delivered -> alerted_at, failed -> bounded
--    exponential backoff (5m doubling, 24h cap). After the 10th failed alert the
--    row leaves the retry pool (alerted_at stamped); the exception itself stays
--    visible on /admin/payments. The admin push notification (src/lib/push.ts)
--    goes out on every alert attempt as a second, durable channel.
-- 2) CREATE ON SCHEMA public stays revoked from anon/authenticated. Verified
--    revoked on the live database 2026-12-02 via has_schema_privilege; this
--    keeps the revoke durable across environment rebuilds.
-- 3) admin_totp_enrolled() feeds the MFA reminder (admin dashboard banner and a
--    line in the daily digest). The platform has a single admin account and TOTP
--    enrollment is admin-only, so any verified TOTP factor means the admin is
--    enrolled. Enforcement after the proposed date is NOT enabled here; it waits
--    on the owner's explicit approval.

revoke create on schema public from anon, authenticated;

alter table public.payment_exception_notifications
  add column if not exists alert_attempts int not null default 0,
  add column if not exists alert_next_attempt_at timestamptz;

create index if not exists payment_exception_notifications_alert_due_idx
  on public.payment_exception_notifications (alert_next_attempt_at)
  where status = 'failed' and alerted_at is null;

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
       and (n.alert_next_attempt_at is null or n.alert_next_attempt_at <= now())
     order by n.created_at
     limit greatest(1, least(coalesce(p_limit, 20), 100))
     for update skip locked
  )
  update public.payment_exception_notifications n
     set alert_next_attempt_at = now() + interval '5 minutes'  -- claim lease, NOT a delivery mark
    from due
   where n.id = due.id
  returning n.outcome, n.amount_cents, n.provider_txn, n.attempts;
end;
$function$;
revoke all on function public.claim_failed_payment_exceptions(int) from public;
grant execute on function public.claim_failed_payment_exceptions(int) to service_role;

create or replace function public.mark_payment_exception_alert(p_txn text, p_delivered boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if p_txn is null or btrim(p_txn) = '' then return; end if;
  update public.payment_exception_notifications
     set alert_attempts = alert_attempts + 1,
         alerted_at = case
           when p_delivered then now()
           when alert_attempts + 1 >= 10 then now()  -- give up after 10 failed alerts; row stays on /admin/payments
           else alerted_at
         end,
         alert_next_attempt_at = case
           when p_delivered or alert_attempts + 1 >= 10 then null
           else now() + interval '1 minute' * least(5 * pow(2::float8, alert_attempts), 1440::float8)
         end
   where provider_txn = p_txn and status = 'failed' and alerted_at is null;
end;
$function$;
revoke all on function public.mark_payment_exception_alert(text, boolean) from public;
grant execute on function public.mark_payment_exception_alert(text, boolean) to service_role;

create or replace function public.admin_totp_enrolled()
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select exists (
    select 1 from auth.mfa_factors f
     where f.factor_type = 'totp' and f.status = 'verified'
  );
$function$;
revoke all on function public.admin_totp_enrolled() from public;
grant execute on function public.admin_totp_enrolled() to service_role;
