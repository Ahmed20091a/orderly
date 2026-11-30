-- 0024: password reset by emailed code instead of a link. Service role only; only a keyed hash of the code is stored.
-- Rollback: drop the three functions, revoke_user_sessions and the table.
create table if not exists public.password_reset_codes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  last_sent_at timestamptz not null default now()
);
alter table public.password_reset_codes enable row level security;
revoke all on public.password_reset_codes from anon, authenticated;
grant all on public.password_reset_codes to service_role;

-- Only a confirmed account can reset: an unconfirmed one finishes sign-up with its sign-up code instead.
create or replace function public.confirmed_user_by_email(p_email text) returns uuid
language sql stable security definer set search_path = public, auth, pg_temp as $$
  select id from auth.users where lower(email) = lower(p_email) and email_confirmed_at is not null limit 1;
$$;

create or replace function public.issue_reset_code(p_user uuid, p_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare last_sent timestamptz;
begin
  select last_sent_at into last_sent from public.password_reset_codes where user_id = p_user for update;
  if last_sent is not null and last_sent > now() - interval '10 seconds' then return 'cooldown'; end if;
  insert into public.password_reset_codes (user_id, code_hash, expires_at, attempts, last_sent_at)
  values (p_user, p_hash, now() + interval '10 minutes', 0, now())
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, last_sent_at = now();
  return 'ok';
end;
$$;

-- A correct code is consumed; five wrong guesses lock the code until a new one is sent.
create or replace function public.check_reset_code(p_user uuid, p_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.password_reset_codes%rowtype;
begin
  select * into r from public.password_reset_codes where user_id = p_user for update;
  if not found then return 'none'; end if;
  if r.expires_at < now() then delete from public.password_reset_codes where user_id = p_user; return 'expired'; end if;
  if r.attempts >= 5 then return 'locked'; end if;
  if r.code_hash = p_hash then delete from public.password_reset_codes where user_id = p_user; return 'ok'; end if;
  update public.password_reset_codes set attempts = attempts + 1 where user_id = p_user;
  return 'bad';
end;
$$;

-- After a password change every device is signed out.
create or replace function public.revoke_user_sessions(p_user uuid) returns integer
language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare n integer;
begin
  delete from auth.sessions where user_id = p_user;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.confirmed_user_by_email(text) from public, anon, authenticated;
revoke all on function public.issue_reset_code(uuid, text) from public, anon, authenticated;
revoke all on function public.check_reset_code(uuid, text) from public, anon, authenticated;
revoke all on function public.revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.confirmed_user_by_email(text) to service_role;
grant execute on function public.issue_reset_code(uuid, text) to service_role;
grant execute on function public.check_reset_code(uuid, text) to service_role;
grant execute on function public.revoke_user_sessions(uuid) to service_role;
