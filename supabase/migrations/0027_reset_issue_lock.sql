-- 0027: review round 6. Two resend requests arriving together for an account with no code row yet
-- both passed the cooldown check. A per-account advisory lock makes the second one see the first.
create or replace function public.issue_reset_code(p_user uuid, p_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare last_sent timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('reset_issue:' || p_user::text, 0));
  select last_sent_at into last_sent from public.password_reset_codes where user_id = p_user for update;
  if last_sent is not null and last_sent > now() - interval '10 seconds' then return 'cooldown'; end if;
  insert into public.password_reset_codes (user_id, code_hash, expires_at, attempts, last_sent_at)
  values (p_user, p_hash, now() + interval '10 minutes', 0, now())
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, last_sent_at = now();
  return 'ok';
end;
$$;
revoke all on function public.issue_reset_code(uuid, text) from public, anon, authenticated;
grant execute on function public.issue_reset_code(uuid, text) to service_role;
