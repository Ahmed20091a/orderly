-- 0049: harden the Google-link trigger: mark, end old sessions and rotate the password inside the database, fail closed.
-- Why: 0048 only wrote the marker and swallowed every error, so a failed marker write let a Google link succeed silently
-- against an account whose password someone else may hold. Now, when the linked account still holds a secret (a password
-- or another sign-in identity), the same transaction that links Google also ends the account's sessions and replaces the
-- password with a random one; the app callback then forces a fresh login, exactly as for any rotation. A brand new Google
-- sign-up (no password, no other identity) is untouched. Any failure aborts the link instead of letting it through.
-- Rollback: re-apply supabase/migrations/0048_google_link_marks_rotation.sql verbatim (restores the mark-only function and trigger).
create or replace function public.mark_google_link_rotation() returns trigger
language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare holds_secret boolean;
begin
  if new.provider is distinct from 'google' then return new; end if;
  select (coalesce(u.encrypted_password, '') <> '')
      or exists (select 1 from auth.identities i where i.user_id = u.id and i.id <> new.id and i.provider <> 'google')
    into holds_secret from auth.users u where u.id = new.user_id;
  -- unknown is treated as "holds a secret": never let a link skip rotation on a read doubt
  if coalesce(holds_secret, true) then
    insert into public.google_rotation_marker (user_id) values (new.user_id) on conflict (user_id) do nothing;
    delete from auth.sessions where user_id = new.user_id;
    update auth.users set encrypted_password =
      extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf'))
     where id = new.user_id;
  end if;
  return new;
end $$;
-- no exception handler on purpose: if the mark, the session delete or the rotation fails, the link itself must fail.
revoke all on function public.mark_google_link_rotation() from public, anon, authenticated;
