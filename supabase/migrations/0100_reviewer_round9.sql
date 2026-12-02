-- Reviewer round 9 (ChatGPT items 1 and 4):
-- 1) Alert semantics: three distinct states instead of two. alerted_at is stamped ONLY
--    on confirmed delivery (email OR push); alert_exhausted_at marks a row that used up
--    its 10 alert attempts WITHOUT confirmed delivery (previously this wrongly stamped
--    alerted_at, recording an alert that never arrived as delivered). Email and push
--    delivery are tracked independently (alert_email_at / alert_push_at). Claim and
--    mark now work by the notification's own id, so rows with provider_txn IS NULL are
--    handled and no row can be matched by a shared transaction reference.
-- 4) admin_totp_enrolled() is scoped to the admin user ids (public.admins), not any
--    verified TOTP factor on the platform.

alter table public.payment_exception_notifications
  add column if not exists alert_exhausted_at timestamptz,
  add column if not exists alert_email_at timestamptz,
  add column if not exists alert_push_at timestamptz;

-- return type changes (id added): drop + recreate
drop function public.claim_failed_payment_exceptions(int);
create function public.claim_failed_payment_exceptions(p_limit int default 20)
 returns table (id uuid, outcome text, amount_cents bigint, provider_txn text, attempts int)
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  return query
  with due as (
    select n.id
      from public.payment_exception_notifications n
     where n.status = 'failed' and n.alerted_at is null and n.alert_exhausted_at is null
       and (n.alert_next_attempt_at is null or n.alert_next_attempt_at <= now())
     order by n.created_at
     limit greatest(1, least(coalesce(p_limit, 20), 100))
     for update skip locked
  )
  update public.payment_exception_notifications n
     set alert_next_attempt_at = now() + interval '5 minutes'  -- claim lease, NOT a delivery mark
    from due
   where n.id = due.id
  returning n.id, n.outcome, n.amount_cents, n.provider_txn, n.attempts;
end;
$function$;
revoke all on function public.claim_failed_payment_exceptions(int) from public;
grant execute on function public.claim_failed_payment_exceptions(int) to service_role;

-- argument list changes (by id, both channels): drop + recreate
drop function public.mark_payment_exception_alert(text, boolean);
create function public.mark_payment_exception_alert(p_id uuid, p_email boolean, p_push boolean)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if p_id is null then return; end if;
  update public.payment_exception_notifications
     set alert_attempts = alert_attempts + 1,
         alert_email_at = case when coalesce(p_email, false) then now() else alert_email_at end,
         alert_push_at = case when coalesce(p_push, false) then now() else alert_push_at end,
         -- delivered = confirmed through EITHER channel; each channel is recorded on its own column
         alerted_at = case when coalesce(p_email, false) or coalesce(p_push, false) then now() else alerted_at end,
         -- giving up is NOT delivery: a row that exhausts its 10 attempts is flagged separately
         alert_exhausted_at = case
           when not (coalesce(p_email, false) or coalesce(p_push, false)) and alert_attempts + 1 >= 10 then now()
           else alert_exhausted_at
         end,
         alert_next_attempt_at = case
           when coalesce(p_email, false) or coalesce(p_push, false) or alert_attempts + 1 >= 10 then null
           else now() + interval '1 minute' * least(5 * pow(2::float8, alert_attempts), 1440::float8)
         end
   where id = p_id and status = 'failed' and alerted_at is null and alert_exhausted_at is null;
end;
$function$;
revoke all on function public.mark_payment_exception_alert(uuid, boolean, boolean) from public;
grant execute on function public.mark_payment_exception_alert(uuid, boolean, boolean) to service_role;

create or replace function public.admin_totp_enrolled()
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
  -- scoped to the admin user ids: a verified TOTP factor belonging to a row in public.admins
  select exists (
    select 1
      from auth.mfa_factors f
      join public.admins a on a.user_id = f.user_id
     where f.factor_type = 'totp' and f.status = 'verified'
  );
$function$;
revoke all on function public.admin_totp_enrolled() from public;
grant execute on function public.admin_totp_enrolled() to service_role;
