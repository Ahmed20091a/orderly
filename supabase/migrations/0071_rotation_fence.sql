-- 0071: rotation fencing token. 0058 made the claim atomic, but the claim only said "claimed" and the clear was
-- unconditional: a worker that stalled past the 15-minute lease could still clear a marker another worker had since
-- claimed and was rotating, and two workers could rotate the same account one after the other. Now a claim hands out a
-- token, and only the holder of that token can finish. A stale holder's finish deletes nothing and reports false.

alter table public.google_rotation_marker add column if not exists claim_token uuid;

drop function if exists public.claim_google_rotation(uuid);

create function public.claim_google_rotation(p_user uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare t uuid;
begin
  update public.google_rotation_marker
     set claimed_at = now(), claim_token = gen_random_uuid()
   where user_id = p_user and (claimed_at is null or claimed_at < now() - interval '15 minutes')
  returning claim_token into t;
  return t;
end $$;

-- Only the claim holder may clear: a matching token, one row deleted. Anything else is false and changes nothing.
create function public.finish_google_rotation(p_user uuid, p_token uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  if p_token is null then return false; end if;
  delete from public.google_rotation_marker where user_id = p_user and claim_token = p_token;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- marking again never steals a live claim; a marker whose lease expired is still claimable, so nothing is lost
create or replace function public.set_google_rotation(p_user uuid, p_pending boolean) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_pending then
    insert into public.google_rotation_marker (user_id) values (p_user)
    on conflict (user_id) do nothing;
    return exists (select 1 from public.google_rotation_marker where user_id = p_user);
  else
    -- the unfenced clear cannot remove a marker a worker currently holds
    delete from public.google_rotation_marker where user_id = p_user and claim_token is null;
    return not exists (select 1 from public.google_rotation_marker where user_id = p_user);
  end if;
end $$;

revoke all on function public.claim_google_rotation(uuid) from public, anon, authenticated;
revoke all on function public.finish_google_rotation(uuid, uuid) from public, anon, authenticated;
revoke all on function public.set_google_rotation(uuid, boolean) from public, anon, authenticated;
grant execute on function public.claim_google_rotation(uuid) to service_role;
grant execute on function public.finish_google_rotation(uuid, uuid) to service_role;
grant execute on function public.set_google_rotation(uuid, boolean) to service_role;
