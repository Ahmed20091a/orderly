-- 0092: public-safe read of a store's customer reviews (feedback rows with a store_slug).
-- Returns only display columns of non-archived rows, most recent first. Store owners
-- moderate by archiving from the admin feedback page, which hides the row here.
-- Service role only, like submit_feedback / rate_feedback: the public read goes through
-- a rate-limited server action, so the anon role never gets direct access to feedback.
create or replace function public.store_reviews(p_slug text)
returns table (id uuid, created_at timestamptz, body text, rating smallint, name text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_slug text := lower(btrim(coalesce(p_slug, '')));
begin
  if v_slug = '' or length(v_slug) > 60 or v_slug !~ '^[a-z0-9-]+$' then
    return;
  end if;
  return query
  select f.id, f.created_at, f.body, f.rating, f.name
  from public.feedback f
  where f.store_slug = v_slug
    and f.archived_at is null
  order by f.created_at desc
  limit 30;
end $$;
revoke all on function public.store_reviews(text) from public;
grant execute on function public.store_reviews(text) to service_role;
