-- 0091: optional star rating as a follow-up step after the feedback message is sent.
-- The widget submits the message first (submit_feedback), then offers stars; picking one
-- updates the same row through this RPC. Service role only, like submit_feedback.
create or replace function public.rate_feedback(p_id uuid, p_rating smallint)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_id is null or p_rating is null or p_rating < 1 or p_rating > 5 then
    return false;
  end if;
  update public.feedback set rating = p_rating where id = p_id and rating is null;
  return found;
end $$;
revoke all on function public.rate_feedback(uuid, smallint) from public;
grant execute on function public.rate_feedback(uuid, smallint) to service_role;
