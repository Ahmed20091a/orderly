-- One account per mailbox. The comparison key lowercases and trims the address;
-- for Gmail it also drops dots and the +tag, for a few other providers only the +tag.
create or replace function public.canonical_email(p_email text) returns text
language plpgsql immutable set search_path = pg_catalog as $$
declare e text := lower(btrim(coalesce(p_email, '')));
        l text; d text;
begin
  if position('@' in e) = 0 then return e; end if;
  l := split_part(e, '@', 1);
  d := substr(e, position('@' in e) + 1);
  if d = 'googlemail.com' then d := 'gmail.com'; end if;
  if d = 'gmail.com' then
    l := replace(split_part(l, '+', 1), '.', '');
  elsif d in ('outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com') then
    l := split_part(l, '+', 1);
  end if;
  return l || '@' || d;
end $$;

-- Hard guarantee, also under concurrent signups: no two accounts share a canonical address.
create or replace function public.enforce_unique_email() returns trigger
language plpgsql security definer set search_path = public, auth, pg_temp as $$
begin
  if new.email is null then return new; end if;
  -- Serialize writers of the same mailbox so two concurrent signups cannot both pass the check.
  perform pg_advisory_xact_lock(hashtext(public.canonical_email(new.email)));
  if exists (select 1 from auth.users u where u.id <> new.id and public.canonical_email(u.email) = public.canonical_email(new.email)) then
    raise exception 'email_taken' using errcode = '23505';
  end if;
  return new;
end $$;

drop trigger if exists enforce_unique_email on auth.users;
create trigger enforce_unique_email before insert or update of email on auth.users
  for each row execute function public.enforce_unique_email();


-- Before a new signup: refuse if a confirmed account owns the mailbox,
-- otherwise drop any unconfirmed attempts for it so the new one replaces them.
create or replace function public.prepare_signup_email(p_email text) returns text
language plpgsql security definer set search_path = public, auth, pg_temp as $$
declare k text := public.canonical_email(p_email);
begin
  perform pg_advisory_xact_lock(hashtext(k));
  if exists (select 1 from auth.users where public.canonical_email(email) = k and email_confirmed_at is not null) then
    return 'taken';
  end if;
  delete from auth.users where public.canonical_email(email) = k and email_confirmed_at is null;
  return 'ok';
end $$;

revoke all on function public.prepare_signup_email(text) from public, anon, authenticated;
grant execute on function public.prepare_signup_email(text) to service_role;
revoke all on function public.enforce_unique_email() from public, anon, authenticated;
