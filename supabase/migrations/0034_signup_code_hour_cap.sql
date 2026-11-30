-- 0034: at most 8 signup codes per account per hour, inside the function itself (the app also limits per email).
alter table public.signup_codes add column if not exists hour_start timestamptz, add column if not exists hour_count int not null default 0;
create or replace function public.issue_signup_code(p_user uuid, p_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare last_sent timestamptz; h_start timestamptz; h_count int;
begin
  if p_user is null or p_hash is null then raise exception 'invalid_request'; end if;
  perform pg_advisory_xact_lock(hashtext('orderly:signup-code'), hashtext(p_user::text));
  select last_sent_at, hour_start, hour_count into last_sent, h_start, h_count from public.signup_codes where user_id = p_user;
  if last_sent is not null and last_sent > now() - interval '10 seconds' then return 'cooldown'; end if;
  if h_start is null or h_start < now() - interval '1 hour' then h_start := now(); h_count := 0; end if;
  if h_count >= 8 then return 'cooldown'; end if;
  insert into public.signup_codes (user_id, code_hash, expires_at, attempts, last_sent_at, hour_start, hour_count)
  values (p_user, p_hash, now() + interval '10 minutes', 0, now(), h_start, h_count + 1)
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, last_sent_at = now(),
        hour_start = excluded.hour_start, hour_count = excluded.hour_count;
  return 'ok';
end;
$$;
revoke all on function public.issue_signup_code(uuid, text) from public, anon, authenticated;
grant execute on function public.issue_signup_code(uuid, text) to service_role;
