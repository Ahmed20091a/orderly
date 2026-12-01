-- Replacement items copy at price 0: the orders total is recomputed from item lines,
-- so priced lines would have made the "free" replacement cost its original total.

-- Create the free replacement: same customer, address, store and items; total 0; fresh
-- tracking code; never counted in the monthly limit; audited.
create or replace function public.admin_create_replacement(p_code text, p_reason text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_orig public.orders;
  v_count integer;
  v_id uuid;
  v_public text;
begin
  perform public.assert_admin_aal2();
  if v_reason not in ('wrong_order', 'wrong_tracking', 'damaged', 'other') then raise exception 'invalid_reason'; end if;
  if v_code !~ '^[0-9a-f]{8,48}$' then raise exception 'invalid_code'; end if;
  select count(*) into v_count from public.orders where public_id like v_code || '%';
  if v_count = 0 then raise exception 'order_not_found'; end if;
  if v_count > 1 then raise exception 'code_too_short'; end if;
  select * into v_orig from public.orders where public_id like v_code || '%';
  if v_orig.replacement_of is not null then raise exception 'already_replacement'; end if;
  if coalesce(v_orig.review_status, 'accepted') <> 'accepted' then raise exception 'order_not_accepted'; end if;
  if exists (select 1 from public.orders o where o.replacement_of = v_orig.id) then raise exception 'already_replaced'; end if;

  insert into public.orders (
    seller_id, customer_name, customer_phone, customer_address, channel, notes,
    status, payment_status, payment_method, delivery_status, total,
    source, review_status, customer_user_id, governorate, shipping_fee, discount, coupon_code,
    replacement_of, replacement_reason
  ) values (
    v_orig.seller_id, v_orig.customer_name, v_orig.customer_phone, v_orig.customer_address, v_orig.channel,
    'بديل مجاني للطلب ' || left(v_orig.public_id, 8) || '. السبب: ' || v_reason,
    'new', 'paid', 'other', 'pending', 0,
    'replacement', 'accepted', v_orig.customer_user_id, v_orig.governorate, 0, 0, null,
    v_orig.id, v_reason
  ) returning id, public_id into v_id, v_public;

  -- Free means every line is free too: the orders total is recomputed from the items,
  -- so the lines go in at price 0 and the total stays 0.
  insert into public.order_items (order_id, name, quantity, price, position)
  select v_id, i.name, i.quantity, 0, i.position
    from public.order_items i where i.order_id = v_orig.id;

  insert into public.audit_log (action, target_type, target_id, details)
  values ('order.replacement_created', 'order', v_id,
          jsonb_build_object('reason', v_reason, 'original', left(v_orig.public_id, 8)));

  return jsonb_build_object('publicId', v_public);
end $$;
