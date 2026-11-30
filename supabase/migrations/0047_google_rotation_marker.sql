-- 0047: remember that a Google-linked account still owes a password rotation.
-- Why: when Google is linked to an older account, its old password must be replaced. If the server dies or the
-- rotation call fails right after linking, nothing used to remember it. Now a marker is written first and cleared after success;
-- the next Google login (or the daily job) finishes the rotation.
-- Additive: one table, three service-only functions. Nothing existing is changed.
-- Rollback: drop function public.set_google_rotation(uuid, boolean); drop function public.google_rotation_pending(uuid);
--           drop function public.list_pending_google_rotations(integer); drop table public.google_rotation_marker;
create table if not exists public.google_rotation_marker (
  user_id uuid primary key references auth.users(id) on delete cascade,
  marked_at timestamptz not null default now()
);
alter table public.google_rotation_marker enable row level security;
revoke all on public.google_rotation_marker from public, anon, authenticated;

create or replace function public.set_google_rotation(p_user uuid, p_pending boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_pending then
    insert into public.google_rotation_marker (user_id) values (p_user) on conflict (user_id) do nothing;
  else
    delete from public.google_rotation_marker where user_id = p_user;
  end if;
end $$;

create or replace function public.google_rotation_pending(p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.google_rotation_marker where user_id = p_user);
$$;

create or replace function public.list_pending_google_rotations(p_older_than_minutes integer default 10)
returns table (user_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select m.user_id from public.google_rotation_marker m
   where m.marked_at < now() - make_interval(mins => greatest(p_older_than_minutes, 0))
   order by m.marked_at limit 50;
$$;

revoke all on function public.set_google_rotation(uuid, boolean) from public, anon, authenticated;
revoke all on function public.google_rotation_pending(uuid) from public, anon, authenticated;
revoke all on function public.list_pending_google_rotations(integer) from public, anon, authenticated;
grant execute on function public.set_google_rotation(uuid, boolean) to service_role;
grant execute on function public.google_rotation_pending(uuid) to service_role;
grant execute on function public.list_pending_google_rotations(integer) to service_role;
