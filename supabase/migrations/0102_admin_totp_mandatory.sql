-- Owner decision (2 December 2026): the authenticator (TOTP) is mandatory for every admin,
-- effective immediately, after the enrolment flow was verified end to end.
--
-- What changes:
--   1. While the switch is on, assert_admin_aal2() no longer falls back to the emailed code:
--      an admin WITH a verified authenticator must present aal2 (as before), and an admin
--      WITHOUT one is refused with totp_enrollment_required until they enrol. Enrolment
--      itself goes through Supabase Auth and needs no admin RPC, so the enrolment flow can
--      never be locked out by this gate.
--   2. The switch ships ON from this migration.
--
-- Recovery path (lost authenticator): the owner clears the switch with one statement
--     update public.admin_security set require_totp = false;
-- which restores the emailed-code path (covered by scripts/aal1-matrix-check.mjs), then
-- sets it back to true once the admin re-enrols. Only the database owner can do this; no
-- API role can flip the switch.
--
-- admin_access() gains three read-only keys (jwt_aal, totp_enforced, totp_enrolled) so the
-- app can route an admin to enrolment vs verification in one call. The existing keys keep
-- their meaning, so an older app build keeps working against this schema.

create or replace function public.assert_admin_aal2()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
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
      raise exception 'mfa_required';  -- authenticator enrolled and required: present aal2
    end if;
    if (select s.require_totp from public.admin_security s where s.id) then
      raise exception 'totp_enrollment_required';  -- mandatory TOTP: enrol an authenticator first
    end if;
    if not public.admin_email_verified() then
      raise exception 'mfa_required';
    end if;
  end if;
end $$;

create or replace function public.admin_access() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'admin', public.is_admin(),
    'aal', case when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' or public.admin_email_verified() then 'aal2' else 'aal1' end,
    'method', case when coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2' then 'totp' when public.admin_email_verified() then 'email' else 'none' end,
    'jwt_aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'totp_enforced', coalesce((select s.require_totp from public.admin_security s where s.id), false),
    'totp_enrolled', exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.factor_type = 'totp' and f.status = 'verified')
  );
$$;

update public.admin_security set require_totp = true, updated_at = now() where id;
