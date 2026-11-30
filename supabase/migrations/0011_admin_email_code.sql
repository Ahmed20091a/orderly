-- Admin second step by emailed one-time code. The code is generated and emailed by the server; only a
-- keyed hash is stored. A verified code is tied to the exact login session, so it cannot be reused by
-- another session. The database, not the app, decides whether a session counts as verified.

create table if not exists public.admin_email_codes (
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null,
  code_hash text not null check (char_length(code_hash) = 64),
  expires_at timestamptz not null,
  attempts integer not null default 0,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, session_id)
);
alter table public.admin_email_codes enable row level security;
revoke all on public.admin_email_codes from anon, authenticated;
grant all on public.admin_email_codes to service_role;

create table if not exists public.admin_email_code_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists admin_email_code_log_user_idx on public.admin_email_code_log (user_id, created_at desc);
alter table public.admin_email_code_log enable row level security;
revoke all on public.admin_email_code_log from anon, authenticated;
grant all on public.admin_email_code_log to service_role;

create or replace function public.admin_session_id() returns uuid
language plpgsql stable set search_path = public, pg_temp as $$
begin
  return nullif(auth.jwt() ->> 'session_id', '')::uuid;
exception when others then
  return null;
end;
$$;

create or replace function public.admin_email_verified() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.admin_email_codes c
    where c.user_id = auth.uid()
      and c.session_id = public.admin_session_id()
      and c.verified_at is not null
      and c.verified_at > now() - interval '12 hours'
  );
$$;
revoke all on function public.admin_email_verified() from public, anon;
grant execute on function public.admin_email_verified() to authenticated;

-- Store a new code for the caller's current session. Resend spacing and an hourly cap apply.
create or replace function public.admin_issue_email_code(p_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  sid uuid := public.admin_session_id();
  last_at timestamptz;
  recent int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if sid is null or p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid_request'; end if;
  perform pg_advisory_xact_lock(hashtext('orderly:admin_code'), hashtext(auth.uid()::text));
  select max(created_at), count(*) into last_at, recent
    from public.admin_email_code_log where user_id = auth.uid() and created_at > now() - interval '1 hour';
  if last_at is not null and last_at > now() - interval '45 seconds' then return 'too_soon'; end if;
  if recent >= 6 then return 'too_many'; end if;
  insert into public.admin_email_code_log (user_id) values (auth.uid());
  insert into public.admin_email_codes (user_id, session_id, code_hash, expires_at, attempts, verified_at)
  values (auth.uid(), sid, p_hash, now() + interval '10 minutes', 0, null)
  on conflict (user_id, session_id) do update
    set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, verified_at = null, created_at = now();
  delete from public.admin_email_codes where expires_at < now() - interval '1 day' and verified_at is null;
  return 'ok';
end;
$$;
revoke all on function public.admin_issue_email_code(text) from public, anon;
grant execute on function public.admin_issue_email_code(text) to authenticated;

-- Check a submitted code. Five wrong tries burn the code; a correct one is used once.
create or replace function public.admin_verify_email_code(p_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c public.admin_email_codes%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then return 'invalid'; end if;
  select * into c from public.admin_email_codes
    where user_id = auth.uid() and session_id = public.admin_session_id() for update;
  if not found or c.verified_at is not null then return 'no_code'; end if;
  if c.expires_at < now() then return 'expired'; end if;
  if c.attempts >= 5 then return 'locked'; end if;
  -- compare digests of both values, so timing does not depend on how many leading characters match
  if sha256(convert_to(c.code_hash, 'utf8')) = sha256(convert_to(p_hash, 'utf8')) then
    update public.admin_email_codes set verified_at = now(), attempts = attempts + 1
      where user_id = c.user_id and session_id = c.session_id;
    return 'ok';
  end if;
  update public.admin_email_codes set attempts = attempts + 1 where user_id = c.user_id and session_id = c.session_id;
  return 'wrong';
end;
$$;
revoke all on function public.admin_verify_email_code(text) from public, anon;
grant execute on function public.admin_verify_email_code(text) to authenticated;

-- A session counts as fully verified with an authenticator (aal2) or with a verified emailed code.
create or replace function public.assert_admin_aal2() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not public.is_admin() then
    raise exception 'forbidden';
  end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' and not public.admin_email_verified() then
    raise exception 'mfa_required';
  end if;
end;
$$;

create or replace function public.admin_access() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'admin', public.is_admin(),
    'aal', case when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' or public.admin_email_verified() then 'aal2' else 'aal1' end,
    'method', case when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' then 'totp' when public.admin_email_verified() then 'email' else 'none' end
  );
$$;
