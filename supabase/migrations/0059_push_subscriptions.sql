-- 0059: web push subscriptions, one row per admin device. Service role reads them to send;
-- admins write only their own devices through the checked RPCs.

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  admin_user uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;

create or replace function public.admin_save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  if coalesce(p_endpoint, '') !~ '^https://' or char_length(p_endpoint) > 500
     or char_length(coalesce(p_p256dh, '')) < 10 or char_length(coalesce(p_auth, '')) < 8 then
    raise exception 'invalid_subscription';
  end if;
  insert into public.push_subscriptions (endpoint, admin_user, p256dh, auth)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update set admin_user = excluded.admin_user, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;

create or replace function public.admin_drop_push_subscription(p_endpoint text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_admin_aal2();
  delete from public.push_subscriptions where endpoint = p_endpoint and admin_user = auth.uid();
end;
$$;

create or replace function public.list_push_subscriptions()
returns table (endpoint text, p256dh text, auth text)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.endpoint, s.p256dh, s.auth from public.push_subscriptions s;
$$;

create or replace function public.drop_push_subscription(p_endpoint text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.push_subscriptions where endpoint = p_endpoint;
end;
$$;

revoke all on function public.admin_save_push_subscription(text, text, text) from public, anon;
revoke all on function public.admin_drop_push_subscription(text) from public, anon;
revoke all on function public.list_push_subscriptions() from public, anon, authenticated;
revoke all on function public.drop_push_subscription(text) from public, anon, authenticated;
grant execute on function public.admin_save_push_subscription(text, text, text) to authenticated;
grant execute on function public.admin_drop_push_subscription(text) to authenticated;
grant execute on function public.list_push_subscriptions() to service_role;
grant execute on function public.drop_push_subscription(text) to service_role;
