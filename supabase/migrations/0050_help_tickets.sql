-- Merchant help desk. A visitor or merchant opens a ticket from the help widget: name, phone, a topic and the first
-- message. Every later message appends to the same ticket, and the owner is notified by email from the server route.
-- Access model: row level security is ON and NO policy grants anon or authenticated anything. The tables are reached
-- only through the functions below: merchant-side calls run as the service role and are authorized by a per-ticket
-- claim secret, admin-side calls run as the signed-in admin and re-check admin + AAL2 inside the database.

create table if not exists public.help_tickets (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  claim_secret text not null,
  user_id uuid null references auth.users (id) on delete set null,
  seller_id uuid null references public.sellers (id) on delete set null,
  name text not null check (char_length(name) between 2 and 80),
  phone text not null check (char_length(phone) between 8 and 20),
  topic text not null check (char_length(topic) between 1 and 60),
  status text not null default 'waiting_support' check (status in ('waiting_support', 'answered', 'closed')),
  unread_for_admin integer not null default 1 check (unread_for_admin >= 0)
);

create table if not exists public.help_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.help_tickets (id) on delete cascade,
  created_at timestamptz not null default now(),
  author text not null check (author in ('merchant', 'admin', 'note')),
  author_label text null check (author_label is null or char_length(author_label) <= 60),
  body text not null check (char_length(body) between 1 and 2000)
);

create index if not exists help_messages_ticket_idx on public.help_messages (ticket_id, created_at);
create index if not exists help_tickets_recent_idx on public.help_tickets (last_message_at desc);

alter table public.help_tickets enable row level security;
alter table public.help_messages enable row level security;
revoke all on public.help_tickets from public, anon, authenticated;
revoke all on public.help_messages from public, anon, authenticated;
grant select, insert, update, delete on public.help_tickets to service_role;
grant select, insert, update, delete on public.help_messages to service_role;

create or replace function public.help_touch_ticket() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.help_tickets
     set last_message_at = new.created_at,
         updated_at = now(),
         status = case when new.author = 'admin' then 'answered' when new.author = 'note' then status else 'waiting_support' end,
         unread_for_admin = case when new.author = 'merchant' then unread_for_admin + 1 else 0 end
   where id = new.ticket_id;
  return new;
end;
$$;
revoke all on function public.help_touch_ticket() from public, anon, authenticated;

drop trigger if exists help_messages_touch on public.help_messages;
create trigger help_messages_touch after insert on public.help_messages
for each row execute function public.help_touch_ticket();

-- Opens a ticket. Returns the claim secret once; the widget keeps it and sends it with every later call.
create or replace function public.help_open_ticket(p_name text, p_phone text, p_topic text, p_body text, p_user uuid default null, p_seller uuid default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
  v_topic text := btrim(coalesce(p_topic, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_secret text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  t public.help_tickets%rowtype;
begin
  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'invalid_name'; end if;
  if char_length(v_phone) < 8 or char_length(v_phone) > 20 then raise exception 'invalid_phone'; end if;
  if char_length(v_topic) < 1 or char_length(v_topic) > 60 then raise exception 'invalid_topic'; end if;
  if char_length(v_body) < 2 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;

  insert into public.help_tickets (claim_secret, user_id, seller_id, name, phone, topic)
  values (
    v_secret,
    coalesce(p_user, auth.uid()),
    coalesce(p_seller, (select s.id from public.sellers s where s.id = coalesce(p_user, auth.uid()))),
    v_name, v_phone, v_topic
  )
  returning * into t;

  insert into public.help_messages (ticket_id, author, body) values (t.id, 'merchant', v_body);
  return jsonb_build_object('ticket_id', t.id, 'claim', v_secret);
end;
$$;
revoke all on function public.help_open_ticket(text, text, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.help_open_ticket(text, text, text, text, uuid, uuid) to service_role;

create or replace function public.help_ticket_thread(p_ticket uuid, p_claim text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.help_tickets%rowtype;
  v_messages jsonb;
begin
  select * into t from public.help_tickets
   where id = p_ticket and claim_secret = coalesce(p_claim, '') and char_length(coalesce(p_claim, '')) >= 32;
  if not found then return null; end if;

  select coalesce(jsonb_agg(jsonb_build_object('author', m.author, 'label', m.author_label, 'body', m.body, 'at', m.created_at) order by m.created_at), '[]'::jsonb)
    into v_messages
    from public.help_messages m where m.ticket_id = t.id and m.author <> 'note';

  return jsonb_build_object('id', t.id, 'status', t.status, 'topic', t.topic, 'name', t.name, 'messages', v_messages);
end;
$$;
revoke all on function public.help_ticket_thread(uuid, text) from public, anon, authenticated;
grant execute on function public.help_ticket_thread(uuid, text) to service_role;

create or replace function public.help_add_message(p_ticket uuid, p_claim text, p_body text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_ok boolean;
begin
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  select true into v_ok from public.help_tickets
   where id = p_ticket and claim_secret = coalesce(p_claim, '') and char_length(coalesce(p_claim, '')) >= 32;
  if not found then return null; end if;

  insert into public.help_messages (ticket_id, author, body) values (p_ticket, 'merchant', v_body);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_add_message(uuid, text, text) from public, anon, authenticated;
grant execute on function public.help_add_message(uuid, text, text) to service_role;

-- Admin side. assert_admin_aal2 raises unless the caller is an admin with a second factor.
create or replace function public.help_admin_note(p_ticket uuid, p_body text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_body text := btrim(coalesce(p_body, ''));
begin
  perform public.assert_admin_aal2();
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket) then raise exception 'not_found'; end if;
  insert into public.help_messages (ticket_id, author, body) values (p_ticket, 'note', v_body);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_admin_note(uuid, text) from public, anon;
grant execute on function public.help_admin_note(uuid, text) to authenticated;

create or replace function public.help_list_tickets(p_limit integer default 50)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_out jsonb;
begin
  perform public.assert_admin_aal2();
  select coalesce(jsonb_agg(row_json order by last_at desc), '[]'::jsonb) into v_out from (
    select t.last_message_at as last_at,
           jsonb_build_object(
             'id', t.id, 'name', t.name, 'phone', t.phone, 'topic', t.topic, 'status', t.status,
             'last_message_at', t.last_message_at, 'unread', t.unread_for_admin,
             'messages', coalesce((
               select jsonb_agg(jsonb_build_object('author', m.author, 'label', m.author_label, 'body', m.body, 'at', m.created_at) order by m.created_at)
                 from public.help_messages m where m.ticket_id = t.id), '[]'::jsonb)
           ) as row_json
      from public.help_tickets t
     order by t.last_message_at desc
     limit greatest(1, least(coalesce(p_limit, 50), 100))
  ) s;
  return v_out;
end;
$$;
revoke all on function public.help_list_tickets(integer) from public, anon;
grant execute on function public.help_list_tickets(integer) to authenticated;

create or replace function public.help_admin_reply(p_ticket uuid, p_body text, p_label text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_body text := btrim(coalesce(p_body, ''));
begin
  perform public.assert_admin_aal2();
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then raise exception 'invalid_body'; end if;
  if not exists (select 1 from public.help_tickets where id = p_ticket) then raise exception 'not_found'; end if;
  insert into public.help_messages (ticket_id, author, author_label, body)
  values (p_ticket, 'admin', nullif(left(btrim(coalesce(p_label, '')), 60), ''), v_body);
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_admin_reply(uuid, text, text) from public, anon;
grant execute on function public.help_admin_reply(uuid, text, text) to authenticated;
