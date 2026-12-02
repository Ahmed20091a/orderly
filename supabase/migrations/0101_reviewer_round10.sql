-- reviewer round 10
-- 5) mark_payment_exception_alert returns whether the UPDATE actually matched a row, so
--    the caller counts a dead-letter only when the state transition happened. A claimed
--    row whose state changed concurrently (already alerted, exhausted, or recovered out
--    of failed) makes the UPDATE a no-op and must NOT be counted.
-- return type changes (void -> boolean): drop + recreate
drop function public.mark_payment_exception_alert(uuid, boolean, boolean);
create function public.mark_payment_exception_alert(p_id uuid, p_email boolean, p_push boolean)
 returns boolean
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if p_id is null then return false; end if;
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
  return found;
end;
$function$;
revoke all on function public.mark_payment_exception_alert(uuid, boolean, boolean) from public;
grant execute on function public.mark_payment_exception_alert(uuid, boolean, boolean) to service_role;

-- 1+2) admin_totp_enrolled is intentionally AGGREGATE: it answers "has ANY admin enrolled
-- a verified TOTP factor yet" for the daily owner digest only. Its single call site is the
-- cron route (service role, no caller session, so auth.uid() is null there and a per-caller
-- filter would silently break the digest). EXECUTE is granted to service_role alone. The
-- per-admin question ("has THIS signed-in admin enrolled") is answered per user through the
-- caller's own session (supabase.auth.mfa.listFactors in src/app/actions/auth.ts), never
-- through this RPC, so one admin enrolling can never unlock or satisfy another admin.
comment on function public.admin_totp_enrolled() is
  'aggregate-only digest helper: true when ANY admin has a verified TOTP factor; service_role-only, called by the daily cron; never a per-session authorization gate';
