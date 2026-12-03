-- 0129: index the five foreign-key columns that had no usable index.
-- Parent-side deletes and joins were seq-scanning these tables.
-- Plain CREATE INDEX: every table here is small, and adding an index is
-- backward- and forward-compatible (old code keeps working either way).

create index if not exists order_payments_seller_idx on public.order_payments (seller_id);
create index if not exists help_tickets_seller_idx on public.help_tickets (seller_id);
create index if not exists help_tickets_user_idx on public.help_tickets (user_id);
create index if not exists push_subscriptions_admin_user_idx on public.push_subscriptions (admin_user);
create index if not exists payment_exception_notifications_seller_idx on public.payment_exception_notifications (seller_id);
