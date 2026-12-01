-- Close the old-token window for admin RPCs: a JWT whose session row is gone (0049 rotation,
-- sign-out-everywhere) is refused even while the token itself is still inside its exp.
-- Verified on the live project (2026-12-01): PostgREST accepts such tokens, auth.getUser does not.

create or replace function public.assert_admin_aal2() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;
  if not exists (select 1 from auth.sessions where id = (auth.jwt() ->> 'session_id')::uuid and user_id = auth.uid()) then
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
revoke all on function public.assert_admin_aal2() from public, anon;
grant execute on function public.assert_admin_aal2() to authenticated;
