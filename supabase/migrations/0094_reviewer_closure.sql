-- 0094: reviewer closure round — rating ownership token + immutable message ids.
-- 1) A feedback rating now requires a one-time token minted by submit_feedback_v2 and
--    stored as a SHA-256 hash (expires after 30 days). Possession of the feedback UUID
--    alone rates nothing: the token is the ownership proof, and it never leaves the
--    submitter's own session. The raw token is never stored, so a database read cannot
--    mint ratings either.
-- 2) help_ticket_thread returns each message's immutable id so notification clients
--    dedupe by id, not by a (timestamp, body length) pair that can collide.

alter table public.feedback
  add column if not exists rating_token_hash text,
  add column if not exists rating_token_expires_at timestamptz;

-- New submit function: returns the row id together with its one-time rating token.
-- The old submit_feedback(text,smallint,text,text,text) keeps working during the deploy
-- window (rows it creates simply cannot be rated later); a later migration drops it.
create or replace function public.submit_feedback_v2(p_body text, p_rating smallint, p_kind text, p_name text, p_store_slug text)
returns table(id uuid, rating_token text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
  v_token text;
begin
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.feedback (body, rating, kind, name, store_slug, rating_token_hash, rating_token_expires_at)
  values (p_body, p_rating, coalesce(p_kind, 'visitor'), coalesce(p_name, ''), coalesce(p_store_slug, ''),
          encode(extensions.digest(v_token, 'sha256'), 'hex'), now() + interval '30 days')
  returning feedback.id into v_id;
  return query select v_id, v_token;
end $$;
revoke all on function public.submit_feedback_v2(text, smallint, text, text, text) from public;
grant execute on function public.submit_feedback_v2(text, smallint, text, text, text) to service_role;

-- Token-checked rating. One row, one rating, 30 days, correct token, not archived.
create or replace function public.rate_feedback(p_id uuid, p_rating smallint, p_token text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_id is null or p_rating is null or p_rating < 1 or p_rating > 5 then
    return false;
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then
    return false;
  end if;
  update public.feedback
     set rating = p_rating
   where id = p_id
     and rating is null
     and archived_at is null
     and rating_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and rating_token_expires_at is not null
     and rating_token_expires_at > now();
  return found;
end $$;
revoke all on function public.rate_feedback(uuid, smallint, text) from public;
grant execute on function public.rate_feedback(uuid, smallint, text) to service_role;

-- The pre-token overload always refuses now: UUID possession is not ownership.
-- Kept (granted, refusing) so the previous client fails gracefully during the deploy
-- window; a later migration drops it once the new client is confirmed live.
create or replace function public.rate_feedback(p_id uuid, p_rating smallint)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return false;
end $$;
revoke all on function public.rate_feedback(uuid, smallint) from public;
grant execute on function public.rate_feedback(uuid, smallint) to service_role;

-- Immutable server message ids for notification dedupe.
create or replace function public.help_ticket_thread(p_ticket uuid, p_claim text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.help_tickets%rowtype;
  v_messages jsonb;
begin
  select * into t from public.help_tickets
   where id = p_ticket and claim_secret = coalesce(p_claim, '') and char_length(coalesce(p_claim, '')) >= 32;
  if not found then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'author', m.author, 'label', m.author_label, 'body', m.body, 'at', m.created_at) order by m.created_at), '[]'::jsonb)
    into v_messages
    from public.help_messages m where m.ticket_id = t.id and m.author <> 'note';

  return jsonb_build_object('id', t.id, 'status', t.status, 'topic', t.topic, 'name', t.name, 'messages', v_messages);
end;
$$;
revoke all on function public.help_ticket_thread(uuid, text) from public, anon, authenticated;
grant execute on function public.help_ticket_thread(uuid, text) to service_role;
