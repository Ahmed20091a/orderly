-- 0058: rotation marker hardening.
-- 1. set_google_rotation now CONFIRMS the state it wrote (true = the requested state is in the table).
-- 2. claim_google_rotation takes atomic ownership between the OAuth callback and the cron worker,
--    so the same account is never rotated twice concurrently; a stale claim expires after 15 minutes.

alter table public.google_rotation_marker add column if not exists claimed_at timestamptz;

drop function if exists public.set_google_rotation(uuid, boolean);

create function public.set_google_rotation(p_user uuid, p_pending boolean) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_pending then
    insert into public.google_rotation_marker (user_id) values (p_user)
    on conflict (user_id) do update set claimed_at = null;
    return exists (select 1 from public.google_rotation_marker where user_id = p_user);
  else
    delete from public.google_rotation_marker where user_id = p_user;
    return not exists (select 1 from public.google_rotation_marker where user_id = p_user);
  end if;
end $$;

create or replace function public.claim_google_rotation(p_user uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  update public.google_rotation_marker set claimed_at = now()
   where user_id = p_user and (claimed_at is null or claimed_at < now() - interval '15 minutes');
  get diagnostics n = row_count;
  return n = 1;
end $$;

create or replace function public.list_pending_google_rotations(p_older_than_minutes integer default 10)
returns table (user_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select m.user_id from public.google_rotation_marker m
   where m.marked_at < now() - make_interval(mins => greatest(p_older_than_minutes, 0))
     and (m.claimed_at is null or m.claimed_at < now() - interval '15 minutes')
   order by m.marked_at limit 50;
$$;

revoke all on function public.set_google_rotation(uuid, boolean) from public, anon, authenticated;
revoke all on function public.claim_google_rotation(uuid) from public, anon, authenticated;
grant execute on function public.set_google_rotation(uuid, boolean) to service_role;
grant execute on function public.claim_google_rotation(uuid) to service_role;
