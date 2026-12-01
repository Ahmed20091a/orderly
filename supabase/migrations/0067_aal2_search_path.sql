-- 0065 replaced assert_admin_aal2 with `set search_path = public` and dropped the pg_temp pin
-- every other security definer carries (round 12 checks pg_temp is listed last). Same function
-- as 0065, search_path restored.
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
      raise exception 'mfa_required';  -- authenticator enrolled and required: email code is not enough
    end if;
    if not public.admin_email_verified() then
      raise exception 'mfa_required';
    end if;
  end if;
end $$;
