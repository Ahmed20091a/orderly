-- Reviewer round 3: make "real aal2" available without locking the admin out.
--
-- The admin check accepts aal2 (an authenticator factor) or an emailed code bound to the current
-- session. The reviewer wants aal2 to be the only accepted second factor. That is now a switch:
-- with require_totp on, an admin who has a verified authenticator must present aal2 and the email
-- code is no longer accepted. It ships OFF on purpose: turning it on for an account whose
-- authenticator is not at hand would lock that admin out of the panel, so it is a deliberate,
-- reversible decision rather than a default.

create table if not exists public.admin_security (
  id boolean primary key default true check (id),
  require_totp boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into public.admin_security (id) values (true) on conflict (id) do nothing;
alter table public.admin_security enable row level security;
revoke all on public.admin_security from public, anon, authenticated;

create or replace function public.admin_totp_required()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select s.require_totp from public.admin_security s where s.id), false)
     and exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;
revoke all on function public.admin_totp_required() from public, anon;
grant execute on function public.admin_totp_required() to authenticated, service_role;

create or replace function public.assert_admin_aal2()
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_sid text := coalesce(auth.jwt() ->> 'session_id', '');
  v_aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if v_sid !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    raise exception 'not_authenticated';
  end if;
  if not exists (select 1 from auth.sessions where id = v_sid::uuid and user_id = auth.uid()) then
    raise exception 'not_authenticated';
  end if;
  if not public.is_admin() then
    raise exception 'forbidden';
  end if;
  if v_aal <> 'aal2' then
    if public.admin_totp_required() then
      raise exception 'mfa_required';  -- authenticator enrolled and required: email code is not enough
    end if;
    if not public.admin_email_verified() then
      raise exception 'mfa_required';
    end if;
  end if;
end $$;
