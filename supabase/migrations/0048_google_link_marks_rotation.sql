-- 0048: record a Google link the moment it happens, so a crash before the app writes its marker cannot lose it.
-- Why: 0047 writes the rotation marker in the app, after Supabase has already linked the Google identity. If the server dies in
-- between, nothing remembers that an older account (possibly opened by someone else with a password) was just linked.
-- This trigger writes the same marker inside the database at link time. The callback, the next login and the daily job then
-- rotate the password and end old sessions exactly as for any other marker.
-- A brand new Google sign-up (user and identity created together) is not marked. The trigger never blocks a login:
-- on any error it does nothing and lets the identity insert go through.
-- Additive: one function and one trigger on auth.identities. Rollback: drop trigger google_link_marks_rotation on auth.identities;
--           drop function public.mark_google_link_rotation();
create or replace function public.mark_google_link_rotation() returns trigger
language plpgsql security definer set search_path = public, auth, pg_temp as $$
begin
  if new.provider = 'google' and exists (
    select 1 from auth.users u where u.id = new.user_id and u.created_at < now() - interval '2 minutes'
  ) then
    insert into public.google_rotation_marker (user_id) values (new.user_id) on conflict (user_id) do nothing;
  end if;
  return new;
exception when others then
  return new;
end $$;

revoke all on function public.mark_google_link_rotation() from public, anon, authenticated;

drop trigger if exists google_link_marks_rotation on auth.identities;
create trigger google_link_marks_rotation after insert on auth.identities
  for each row execute function public.mark_google_link_rotation();
