-- The visitor can end their own conversation (claim-scoped), same result as an admin close.

create or replace function public.help_close_ticket(p_ticket uuid, p_claim text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.help_tickets set status = 'closed', updated_at = now()
   where id = p_ticket and claim_secret = coalesce(p_claim, '') and char_length(coalesce(p_claim, '')) >= 32
     and status <> 'closed';
  if not found then return null; end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.help_close_ticket(uuid, text) from public, anon, authenticated;
grant execute on function public.help_close_ticket(uuid, text) to service_role;
