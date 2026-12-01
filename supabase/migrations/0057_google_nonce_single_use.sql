-- Google OAuth intent nonce: issued at start, consumed atomically at callback, single-use server-side.

create table if not exists public.google_nonces (
  nonce text primary key,
  expires_at timestamptz not null
);
alter table public.google_nonces enable row level security;
revoke all on public.google_nonces from public, anon, authenticated;

create or replace function public.google_new_nonce(p_nonce text, p_ttl_seconds integer)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if char_length(coalesce(p_nonce, '')) < 16 or p_ttl_seconds < 30 or p_ttl_seconds > 3600 then
    raise exception 'invalid_nonce';
  end if;
  delete from public.google_nonces where expires_at < now();
  insert into public.google_nonces (nonce, expires_at) values (p_nonce, now() + make_interval(secs => p_ttl_seconds));
end;
$$;

-- Atomic consume: a replayed or expired intent nonce is gone.
create or replace function public.google_use_nonce(p_nonce text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare gone integer;
begin
  delete from public.google_nonces where nonce = coalesce(p_nonce, '') and expires_at > now();
  get diagnostics gone = row_count;
  return gone = 1;
end;
$$;

revoke all on function public.google_new_nonce(text, integer) from public, anon, authenticated;
revoke all on function public.google_use_nonce(text) from public, anon, authenticated;
grant execute on function public.google_new_nonce(text, integer) to service_role;
grant execute on function public.google_use_nonce(text) to service_role;
