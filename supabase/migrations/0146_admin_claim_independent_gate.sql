-- 0146 — admin authorization stops trusting the JWT claims (problem 24).
--
-- Before this migration is_admin() asked auth.uid(), which is read from
-- request.jwt.claims, and assert_admin_aal2() read the aal claim from the same
-- place. Any direct database session (the table owner, or any login role) can
-- set request.jwt.claims to whatever it likes, so it could call every admin
-- function. 0144 fixed attribution only (trusted_actor() returns null outside
-- the API); it never touched authorization.
--
-- The one signal a SQL session cannot forge is session_user. PostgREST logs in
-- as authenticator and then does SET ROLE authenticated, so a request that came
-- through the API with a signature-verified JWT always has
-- session_user = 'authenticator'. A direct psql, dashboard SQL editor or owner
-- connection has session_user = its login role (postgres). That is the same
-- primitive 0144 used inside trusted_actor(), now used for the gate itself.
--
-- The emailed-code fallback is also removed: two-factor means aal2 or nothing.

create or replace function public.is_trusted_session()
returns boolean
language sql
stable
set search_path = pg_catalog, pg_temp
as $$
  select session_user = 'authenticator';
$$;
revoke all on function public.is_trusted_session() from public, anon;
grant execute on function public.is_trusted_session() to authenticated, service_role;

-- Admin identity is still a row in public.admins keyed by auth.uid(); the caller
-- must also be an API session, so a forged claim in a direct session is not
-- enough to be an admin.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.is_trusted_session()
     and exists (select 1 from public.admins a where a.user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public, anon, authenticated;

create or replace function public.assert_admin_aal2() returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_sid text := coalesce(auth.jwt() ->> 'session_id', '');
  v_aal text := coalesce(auth.jwt() ->> 'aal', 'aal1');
begin
  if not public.is_trusted_session() then
    raise exception 'forbidden';
  end if;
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
      raise exception 'mfa_required';  -- authenticator enrolled and required: present aal2
    end if;
    if (select s.require_totp from public.admin_security s where s.id) then
      raise exception 'totp_enrollment_required';  -- mandatory TOTP: enrol an authenticator first
    end if;
    raise exception 'mfa_required';  -- no emailed-code fallback any more: aal2 or nothing
  end if;
end;
$$;
revoke all on function public.assert_admin_aal2() from public, anon;
grant execute on function public.assert_admin_aal2() to authenticated, service_role;

-- The admin panel reads this to decide what to show. The emailed-code route is
-- gone, so the only method reported is totp.
create or replace function public.admin_access()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'admin', public.is_admin(),
    'aal', case when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' then 'aal2' else 'aal1' end,
    'method', case when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' then 'totp' else 'none' end,
    'jwt_aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'totp_enforced', coalesce((select s.require_totp from public.admin_security s where s.id), false),
    'totp_enrolled', exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.factor_type = 'totp' and f.status = 'verified')
  );
$$;
revoke all on function public.admin_access() from public, anon;
grant execute on function public.admin_access() to authenticated, service_role;

-- The emailed-code functions keep working so the old login screen does not
-- error, but they no longer unlock anything: assert_admin_aal2() ignores them.
-- Nothing else reads admin_email_verified() for authorization.
revoke execute on function public.admin_email_verified() from authenticated;
grant execute on function public.admin_email_verified() to service_role;

insert into public.schema_migrations (version, name) values
  ('0146', 'admin_claim_independent_gate')
on conflict (version) do nothing;
