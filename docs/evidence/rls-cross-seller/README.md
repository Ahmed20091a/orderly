# Live cross-seller RLS negative test — 2026-12-03 17:40 EET (prod)

Actor: test seller 3 (e45e6402-bf5e-4680-b66d-ca46bc6391d9), signed in fresh through the app's
own login form (vault-filled password, never exposed); a real Supabase JWT was obtained in-page
and used against PostgREST + RPC directly. The password field was cleared in-page and no token
or secret was recorded.

Targets: seller 2a858b03-2bea-4613-90bd-122ad2a78b9f (Shopify test store, 286 orders) and
seller c23a9e8b-277b-4fc2-8465-c90f3996ce25 (الهدي, 1 product).

## Reads (PostgREST, actor JWT)
- orders?seller_id=eq.2a858b03 → 200, 0 rows (actor's own orders query returns his 3)
- products?seller_id=eq.c23a9e8b → 200, 0 rows
- store_configs?seller_id=eq.2a858b03 → 200, 0 rows
- seller_gateways?seller_id=eq.2a858b03 → 200, 0 rows
- sellers?id=eq.2a858b03 → 200, 0 rows

## Write (PostgREST)
- PATCH /rest/v1/orders?id=eq.e5ad7192-… {customer_name:"rls-probe"} → 200 [] (zero rows
  matched, zero affected). Verified unchanged afterwards: customer_name still "Mona
  OrderlyTest", status new, review_status accepted.

## RPC bypass attempts (valid arguments, real security-definer paths)
- review_order(e5ad7192…, "accept") → P0001 order_not_found (ownership filter seller_id =
  auth.uid() hides the row)
- review_order(e5ad7192…, "reject") → P0001 order_not_found
- seller_mark_refund_state(e5ad7192…, "completed") → P0001 forbidden
- admin_stats() as a non-admin seller → P0001 forbidden

Result: no cross-seller read, write or RPC path reached another seller's data. Complements the
local rls-two-merchants suite (80/80) which covers every seller_id-bearing table generically.
