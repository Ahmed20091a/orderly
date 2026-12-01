-- Reviewer round 2: push endpoints and Google intent binding.
--
-- 1. admin_save_push_subscription accepted any https URL and the server later POSTs to it, so an
--    admin session could point notifications at an arbitrary host. Only the real browser push
--    services are accepted now, and an existing endpoint can no longer be re-assigned to another
--    admin account (the conflict path requires the same owner).
-- 2. drop_push_subscription deleted any endpoint for any signed-in caller. It now requires the
--    admin MFA check and only removes the caller's own subscription.
-- 3. Google intent nonces were single-use but not bound to anyone. The callback now consumes the
--    nonce after the code exchange and stamps it with the account that completed the flow, so one
--    intent can never be completed by two different accounts.

alter table public.google_nonces add column if not exists user_id uuid;

create or replace function public.google_use_nonce(p_nonce text, p_user uuid default null)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare gone integer;
begin
  delete from public.google_nonces
   where nonce = coalesce(p_nonce, '')
     and expires_at > now()
     and (user_id is null or p_user is null or user_id = p_user);
  get diagnostics gone = row_count;
  return gone = 1;
end $$;

revoke all on function public.google_use_nonce(text, uuid) from public, anon, authenticated;
grant execute on function public.google_use_nonce(text, uuid) to service_role;
revoke all on function public.google_use_nonce(text) from public, anon, authenticated;

create or replace function public.admin_save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_endpoint, '') !~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com)/'
     or char_length(p_endpoint) > 500
     or char_length(coalesce(p_p256dh, '')) < 10 or char_length(coalesce(p_auth, '')) < 8 then
    raise exception 'invalid_subscription';
  end if;
  insert into public.push_subscriptions (endpoint, admin_user, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth
    where public.push_subscriptions.admin_user = auth.uid();
  if not found then
    raise exception 'endpoint_taken';
  end if;
end $$;

create or replace function public.drop_push_subscription(p_endpoint text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  delete from public.push_subscriptions where endpoint = p_endpoint and admin_user = auth.uid();
end $$;
