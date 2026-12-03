-- Index the foreign keys that the hot paths and the order-delete cascade walk.
-- Additive only: no column, constraint or function changes, so the previous app version runs unchanged against it.
-- Found by the pg_constraint / pg_index review (8 FK columns had no leading index); these three sit on order or payment lookups.
create index if not exists order_payments_order_idx on public.order_payments (order_id);
create index if not exists platform_events_order_idx on public.platform_events (order_id) where order_id is not null;
create index if not exists payment_exception_notifications_payment_idx on public.payment_exception_notifications (payment_id);
