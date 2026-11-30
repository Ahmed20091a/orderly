-- 0021: lets the sign-in action tell "no account with this email" apart from "wrong password".
-- Service role only. Rollback: drop function public.account_exists_by_email(text);
create or replace function public.account_exists_by_email(p_email text) returns boolean
language sql stable security definer set search_path = public, auth, pg_temp as $$
  select exists (select 1 from auth.users where public.canonical_email(email) = public.canonical_email(p_email));
$$;
revoke all on function public.account_exists_by_email(text) from public, anon, authenticated;
grant execute on function public.account_exists_by_email(text) to service_role;
