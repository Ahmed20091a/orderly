-- 0109: backfill real completed records for legacy refunded orders (pre-0108).
-- The revenue rule treats a refunded order without a record as completed; this makes
-- that explicit in the ledger so the history is real rows, not an inference.
insert into public.order_refunds (order_id, amount, method, state, created_by)
select o.id, o.total, 'full', 'completed', null
from public.orders o
where o.payment_status = 'refunded' and o.total > 0
on conflict (order_id) do nothing;
