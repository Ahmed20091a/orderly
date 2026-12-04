# Orderly running record (for the next collected reviewer package)

Rule from Ahmed (2026-12-03 14:41 EET): keep every change here and send to reviewers as one collected package, not one-off items.
Each entry: version, what changed, evidence, honest gaps. Newest last. Not yet sent to reviewers unless marked SENT.

## v10.1.51, commit 435497d, migration 0126 (2026-12-03)  [not sent]
- What: owner mail and admin push on signup and help routes run after the response (src/lib/background.ts); store page reads cached 60 s; indexes order_payments_order_idx, platform_events_order_idx, payment_exception_notifications_payment_idx.
- Evidence: vitest 463, tsc, lint clean; CI run 47097163286 (code) and 47097809177 (0126) green; prod EXPLAIN review, slowest 2.3 ms; / /login /s/paytest3 200.
- Gaps: open-store cached path not live-verified (no open store); ISR impossible with per-request CSP nonce; 5 small FKs unindexed.

## v10.1.52, commit c2e1ddf, migration 0127 (2026-12-03)  [not sent as a package; item 10 closed by both reviewers]
- What: Shopify pull stores why a pull failed: auth, pii, throttled, unavailable, network, bad_response, error. Arabic label per cause on the pull card and the sync button. 0127 only widens the status CHECK, applied before deploy.
- Evidence: vitest 465 passed, tsc and lint clean; pull-check 33/33; acl-audit-check 17/17; CI green on c2e1ddf; prod constraint lists 10 statuses.
- Live test (real prod, real store orderly-pii-test, screenshots in /downloads/live10): 
  1. Store address changed to a store that does not exist, real sync button: Shopify returned 404, stored unavailable, card showed the unavailable message. Restored the address, sync went back to ok, cursor unchanged.
  2. Connect form with a fake token: Shopify refused it, UI showed the rejected-key message, nothing saved.
- Honest gaps: throttled, network and bad_response not induced live (would need hammering Shopify or breaking its network); stored auth not induced live (revoking the seed token would destroy it); those are covered by unit tests only.

## 0128 database map comments (2026-12-03)  [not sent]
- What: all 35 public tables and views carry a comment starting with a group name (9 groups); docs/DATABASE-MAP.md. Comments only, nothing renamed or moved.
- Evidence: prod query shows 0 objects without a comment; site 200 after; vitest test for the migration.
- Gaps: groups exist as comments only, not as separate schemas (moving tables would break the live app).

## Problems board (2026-12-03)
- docs/PROBLEM-REGISTER.json is the source of truth: 44 fixed, 8 partial, 24 open at 14:37. Section for the 6 MEDOCODE steps added with a strict audit: 0 full, 4 partial, 2 open.

## Pending in this record
- Button test of v10.1.52 (phone and PC, public and dashboard): see report in chat; PC pages timed out in part.

## Item 11 closed: read_customers live (2026-12-03 16:18 EET)  [not sent]
- What: added read_customers to the existing "Orderly Seed" legacy custom app (store admin, Settings - Apps - Develop apps - 455068254209 - Admin API integration). Shopify applied the scope to the CURRENT token: no reinstall, no new token, nothing invalidated. Verified live via /admin/oauth/access_scopes.json: write_orders, read_orders, read_customers, read_all_orders.
- Store admin access: the saved cloud-browser session (config-c) was already signed into Shopify as orderlyeg.app@gmail.com; no passkey or password was asked. Item 12 (Shopify dashboard sign-in) closed with it.
- End-to-end live proof (real prod, real store): test seller "متجر اختبار المدفوعات" (0 orders this month; its password reset via SQL to a new random one, saved in the vault as "Orderly payments test seller"). Connected Shopify through the real connect form, created order #1290 on the store with buyer E2E Buyer / +201055443322, pressed "تحديث دلوقتي": pull status ok, cursor advanced to 7201635336261, order imported with the buyer's name, phone and 150.00 total (screenshot). Second pull: no duplicate, cursor steady.
- Also verified: the app's exact GraphQL query now returns customer firstName/lastName/phone and shippingAddress (before the scope these were redacted, the old "pii" failure).
- Honest gaps: the first test seller "متجر اختبار شوبيفاي" hit its free monthly cap (286/50), so its own sync reports the by-design plan-limit state and will import when the limit renews; the PII import itself is proven on the payments test seller. Orders created before a connection are not back-imported (pull reads from connect time forward), which is the designed cursor behavior.

## Problems board (2026-12-03 16:18)
- Register: 46 fixed, 8 partial, 29 open, 83 items. New Codera section (7 open items, solve at the very end, from Ahmed's voice notes 16:07-16:12): daily free-tier limit, king-in-programming quality, full-stack hardening (backend king above all), natural conversation, payments/subscriptions, our-side audit + bio/settings, files/PACK/images understanding + image generation.

## Backend digest audit (2026-12-03 16:28 EET)  [not sent]
- Scope: the digest's audit checklist (RLS per table, anon grants, service_role leaks, Paymob HMAC + dedupe, EXPLAIN ANALYZE BUFFERS, composite index, admin checks against DB).
- Results, all verified against prod DB and the real code:
  1. RLS enabled on every public table (0 without).
  2. No anon table grants; authenticated DELETE/INSERT/UPDATE grants are gated by own-row RLS policies (seller_id = auth.uid() + seller_is_active()).
  3. No service_role/sb_secret in any client file; server-only env; /s/<store> reads only narrow SECURITY DEFINER RPCs (slug, name, currency, product id/name/price).
  4. Paymob webhook: HMAC 401 on mismatch; record_gateway_payment does lock + provider_txn dedupe + exact amount match in one transaction.
  5. orders_seller_created_idx (seller_id, created_at DESC) exists; order list EXPLAIN ANALYZE: index scan, 0.077 ms, 4 buffers; search variant 0.16 ms.
  6. Admin authz checks the DB (admin_access/admin_email_verified) plus session aal, not stale JWT claims.
  7. pg_stat_statements: no application query in top mean or total time; admin_stats count is a 4.4 ms seq scan at 287 orders (grows linearly - watch, not a problem at this scale).
- Fixes needed: none. New problem items: none.

## Migration 0129 fk indexes round 2 (2026-12-03 16:29 EET)  [not sent]
- What: 5 plain indexes on the only FK columns still unindexed: order_payments.seller_id, help_tickets.seller_id, help_tickets.user_id, push_subscriptions.admin_user, payment_exception_notifications.seller_id. (orders.customer_user_id, orders.replacement_of, platform_events.order_id were already covered by partial indexes.)
- Evidence: applied to prod, all 5 present in pg_indexes; zero FK columns left without a first-column index; vitest 10/10 incl. the new 0129 test. No code change, no deploy needed; index add is compatible both directions.
- Gaps: none for this item.

## Plan limits check, speed item 9 (2026-12-03 16:30 EET)  [not sent]
- Measured live: database 15 MB of the 500 MB free tier (3%); pooler max_connections 60 with 15 in use; daily cron maxDuration 60s; app region dub1, DB eu-west-1 (cross-region round trips on every query - a candidate cause of felt lag).
- Published: Supabase free = 500 MB DB, paused after a week inactive, 2 projects (supabase.com docs). Vercel Hobby = 1M function invocations, 100 GB fast data transfer, 4 CPU-hrs active CPU, 1M CDN requests per month (vercel.com docs).
- This is the groundwork the load test (speed 6) waits on; it still needs Ahmed's traffic number.

## 2026-12-03 16:33-16:40 EET  [not sent]
- BOARD FROZEN per Ahmed (16:35): no status edits or re-renders until he asks. Register restored to the 16:33 state (44 fixed / 5 awaiting / 7 partial / 27 open). Status tracking continues here.
- Payments dup-webhook LIVE proof (payments item 4, awaiting): rolled-back prod tx - real submit_store_order on paytest3 (160 EGP), first record_gateway_payment 'paid', replay 'duplicate', 1 row only, 0 persisted after rollback. HMAC path remains covered by code+tests only (real signed callback = open payments item 5).
- Learned: all 287 prod orders are source='manual'; the storefront order path had never run in prod before that test.
- db item 8 fixed IN CODE (needs deploy): all 16 select(*)/select() queries now explicit column lists (ORDER_COLS/ITEM_COLS/SELLER_COLS + products/leads lists). tsc clean, 470/470 vitest.
- db item 7 DONE live: migration 0130 - public.schema_migrations, 130 backfilled rows, RLS on, no anon/auth access; src/tests/migrations-register.test.ts forces every future migration to register itself.
- Review package awaiting-1 produced for the 5 awaiting items (Shopify 11, 12; 0129 FK indexes; speed 9; payments dup-webhook) and handed to main for the bridge.
- Held: 10 local commits; deploy pending the 27-point review decision.

## v10.1.53 DEPLOYED (2026-12-03 16:43 EET)
- 27-point review on the 11-commit batch: 25 pass, 2 n/a (19 file upload - no upload feature; none other), 0 fail. Verified this round: batch secret scan clean, npm audit 0 vulns, tsc clean, 470/470 vitest, RLS/grants/service_role/HMAC re-verified in the 16:27 audit, 0129/0130 additive+both-directions. Live smoke: prod 200, CSP nonce + HSTS + X-Frame-Options DENY + nosniff headers present, footer v10.1.53.
- Deploy hiccup: rm -rf of /tmp/deploy-nogit wiped the .vercel project link, first build hit a new empty "deploy-nogit" project with no env vars (junk project left in account, 2 failed builds, prod untouched). Fixed by vercel link --project orderly-eg. Deployment orderly-1mz6qn7ig-ahmed-eid4.vercel.app READY.
- New internal items registered (board NOT re-rendered per freeze): load-test concurrent-user target (blocked on Ahmed's traffic number; self-ceiling 100 concurrent, revisable) and dub1/eu-west-1 region decision.
- Reviewer round 1 verdicts: Shopify 11 PASS 94 (evidence follow-ups), Shopify 12 FAIL 68 (fresh-session test needed), 0129 PASS 92 (follow-ups), speed 9 FAIL 57 (real latency p50/p95 etc.), Paymob 4 PARTIAL 76 (signed callback e2e needed).
- 0129 follow-up evidence: all 5 indexes indisvalid=t indisready=t, definitions captured, all-FK audit query returns 0 rows, 0129+0130 in schema_migrations.
- Shopify 11 follow-up evidence: order 3567efad-d7e1-4c8a-903d-690e28b5f5f6 (E2E Buyer, +201055443322, 150.00 EGP, seller e45e6402 only), live access_scopes = write_orders/read_orders/read_customers/read_all_orders, RLS on orders = sellers see own rows only.

## Reviewer round-2 work (2026-12-03 16:44-16:50 EET)
- Shopify 12 fresh-session test (cookieless cloud browser, 2FA untouched): Shopify login w/ hCaptcha -> Google password challenge -> MANDATORY 2FA page (security code via other-device passkey / security key none eligible / tap-yes on phone / phone-as-key / SMS to **68 = Ahmed's phone). Stopped per rule. Verdict: reviewer objection confirmed - fresh login needs Ahmed's device; saved session is the working path. Proposal: enroll TOTP authenticator on the Google account + vault the key (needs Ahmed).
- Screenshots: /downloads/cloud-browser-20261203-144528.png (login+captcha), 144544 (password challenge), 144603 (2FA selection).
- PAYMOB PROD BLOCKER FOUND: prod GATEWAY_SEAL_KEY is 11 chars (official env pull), seal.ts requires >=32 -> sealingAvailable false -> /api/gateways/seal 503s (no seller can save Paymob keys) and every webhook unseal fails -> 401. Paymob is effectively DOWN on prod. Test seller's blob was sealed with an older key. Fix = new key + redeploy + re-seal: global prod setting, NEEDS Ahmed's approval. Live proof: forged-signature POST -> 401, order untouched (16:48).
- Speed 9 evidence: TTFB n=30 /login p50 265ms p95 306ms, / p50 261ms p95 346ms (from our sandbox, not Egypt); DB server-side 0.077ms; pooler 60 max / 15 used; Vercel Hobby documented max duration 300s, 2GB/1vCPU, autoscaling, no published concurrency cap. Load-test ceiling self-set 100 concurrent, abort: p95>2s, errors>1%, any 5xx, DB conns>50, Vercel throttling. Region framing corrected (Dublin/Ireland close; lag cause needs real client-side proof).
- 0129 follow-ups: 5 indexes indisvalid/indisready = t, definitions captured, all-FK audit query = 0 rows, 0129+0130 in schema_migrations.
- Shopify 11 follow-ups: order 3567efad (E2E Buyer) single-seller, live access_scopes JSON, RLS own-row.
- Test storefront order 29805bc2f686c40203e05ea13ae901e5170c1b8ce398fdf4 (Webhook Buyer, paytest3, 160 EGP, paymob_order_id 999000112) COMMITTED for the e2e callback test - REMAINS unpaid; restore pending the seal-key fix, then run the signed-callback e2e and clean up (order->unpaid already verified allowed by guards).
- Round-2 pack: /downloads/review-pack-round2.txt handed to main.

## 2026-12-03 16:54 EET — Paymob seal-key fix + genuine signed-callback e2e (round 2, item Paymob 4)
- ROOT CAUSE (prod): GATEWAY_SEAL_KEY in Vercel production was 11 chars; seal.ts requires >=32 -> sealingAvailable=false -> seal route 503 + every webhook unseal 401. Paymob effectively down on prod.
- FIX (approved by Ahmed 16:49 via parent): generated new 64-char key, set in Vercel production env only (preview var untouched), redeployed (orderly-ahsxslcm4, READY, prod 200), re-sealed test seller paymob keys under the new key. Note: seller_gateways_touch trigger flips enabled=false on sealed change (by design); re-enabled after re-seal.
- E2E through the real prod endpoint /api/webhooks/paymob/<seller>, all with genuine HMAC-SHA512 signatures under the test seller's hmacSecret:
  1. genuine signed callback txn 900000001 (EGP 160.00) -> 200 {"result":"paid"}, order 29805bc2... flipped paid, order_payments row outcome=paid
  2. exact replay -> 200 {"result":"duplicate"}, no new row (dedupe held)
  3. forged HMAC -> 401 rejected before any processing
  4. wrong amount (159.00) vs already-paid order -> 200 {"result":"already_paid"} + duplicate_paid review row (open) + designed owner alert email
  5. unknown order ref -> 200 {"result":"unknown_order"}
  6. wrong amount (159.00), fresh txn 900000004, order unpaid -> 200 {"result":"amount_mismatch"} + amount_mismatch review row (open), order stayed unpaid
- CLEANUP: order 29805bc2 restored to unpaid + paymob_order_id null; store paytest3 store_open back to false. order_payments keeps 3 rows (900000001 paid, 900000002 duplicate_paid, 900000004 amount_mismatch) left as records per no-delete rule; the 2 open review rows are visible in the payment-review UI as designed.

## 2026-12-03 17:00 EET — TOTP authenticator enrolled on orderlyeg.app@gmail.com (approved 16:49)
- Added a NEW authenticator app to the Google account (nothing replaced: 1 passkey, Google prompt on Ahmed's Oppo, and phone **68 all unchanged). 2FA still on, require_totp untouched.
- Setup key saved in the vault on login "Orderly Google (orderlyeg.app@gmail.com)" (totp field); never printed.
- Google accepted the vault-generated 6-digit confirmation code on the first try: service-side enrollment verified ("Authenticator - Added just now"). Fresh logins can now be completed with vault totp_code when Google offers the authenticator step; Google may still prefer device prompt on challenges.
- Access path used: saved config-c session -> password re-verify via vault -> Ahmed tap-Yes -> number-match 56 -> number-match 30 (a reload re-armed the guard once). QR screenshot captured for Ahmed's optional phone copy (relayed via parent).
- Backup codes not set on the account; offered as an option.

## 2026-12-03 17:03 EET — Condition-2 evidence: live-DB function match (security open item)
- New read-only script scripts/live-function-match.mjs: parses all 130 migrations (comment-stripped, position-ordered, overload-aware create/drop tracking) and compares against LIVE pg_proc by name + parameter count. Zero trust in builder logs.
- Result on prod: expected=152 live=152 missing=0 drift=0 extra=0 — every public-schema function on prod is exactly what the migrations define, no drift either direction. Evidence doc: docs/security-live-function-match.md, exit 0.
- Two earlier false positives were matcher bugs (rollback comments scanned as drops; per-file create/drop ordering; overload-blind drops) — fixed and noted for reviewer transparency.
- Also verified: schema_migrations has all 130 rows 0001-0130 (created by 0130), so the "no migrations-history table" db item is resolved by 0130 itself.

## 2026-12-03 17:16 EET — Paymob root cause #2 + real Paymob test payment; Shopify 12 solved
- PAYMOB 30/11 ROOT CAUSE (the real one): the sealed blob held ONLY hmacSecret — secretKey was never saved, so Intention creation always 502'd. Fixed 17:11 (Ahmed's two vault approvals): all 4 Paymob test keys re-saved through the app's own gateway form (server-side seal under the new key; keys never visible to us). /api/pay/start then returned 200 with a real Unified Checkout URL (was 502).
- REAL PAYMOB TEST PAYMENT 17:12 (before Ahmed's hold arrived): published Paymob test card on the Unified Checkout, 3DS auto-passed (test mode, no money), success redirect txn 587368765 / Paymob order 669279599. The real server-to-server callback passed HMAC verification against the re-sealed blob and was recorded as order_mismatch (open review) — DESIGNED: the staged order carried synthetic bindings to old Paymob order 999000112 from the 16:52 callback tests, and the conflicting-binding guard refused to attach a payment for a different Paymob order. Clean paid e2e on a fresh order is pending Ahmed's return per his 17:12 hold.
- Test seller 3 password reset (old vault password stale; 1 failed UI login first), new random password vaulted (copy link relayed). GATEWAY_SEAL_KEY vault entry synced to the new prod key (copy link relayed).
- Cleanup: order 29805bc2 unpaid + paymob_order_id null; paytest3 store_open=false; order_payments test rows kept as records (2 open review rows by design); owner-alert emails at 16:52 (duplicate_paid) and 17:12 (order_mismatch) are test artifacts.
- SHOPIFY 12 SOLVED 17:14: fresh --no-save-cookies session, Shopify -> Google SSO (full identifier path, not remembered account) -> password -> mandatory 2SV -> NEW "Google Authenticator" option -> vault totp_code accepted first try -> admin.shopify.com/store/orderly-pii-test. Screenshot /downloads/cloud-browser-20261203-151500.png. Fresh logins now fully automatable without Ahmed's phone, 2FA strengthened not weakened.
- Round-2 pack UPDATED (17:20) with items 2 and 5 rewritten; secret-scanned clean; sent to parent with the Shopify admin screenshot.

## 2026-12-03 ~17:30 EET — Clean Paymob paid e2e on a NEW order (ChatGPT round-3 ask)
Full real buyer path, no synthetic bindings:
1. New order via the real storefront server action: order dded5981-87eb-47ac-aa3b-6d07c98311c5 (public 2ed2c031…), buyer "Clean Buyer", 2 × منتج تجريبي + delivery = 260.00 EGP, payment method Paymob. Store paytest3 (test seller 3, e45e6402-…) was opened for the test and closed after.
2. Real intention: /api/pay/start returned 200 with a Unified Checkout URL; order bound to Paymob order 669292307 by the app itself.
3. Real test-mode payment on eg.checkout.paymob.com: card 5123456789012346 / 12/28 / 123, 3DS auto-passed, transaction 587380490 (integration 6083651).
4. Real signed server callback (HMAC verified by the app) flipped the order to paid at 15:27:06 UTC; buyer track page shows الدفع: مدفوع / 260 ج.م.
5. Exactly ONE order_payments row: 1f7e57a8-d565-44a2-a7b2-ec12cea8ba5a, paymob, provider_txn 587380490, 26000 cents, outcome=paid, paymob_order_id 669292307.
6. Replay check: reconstructed the same callback (fields from Paymob's own success-redirect params; HMAC computed in-page with WebCrypto from the vaulted HMAC — secret never left the browser) and POSTed it to the webhook → HTTP 200 {"result":"duplicate"}; still exactly one payment row, order still paid. Also confirmed the in-page digest equals Paymob's own redirect HMAC byte-for-byte.
Housekeeping found+fixed during staging: re-sealing via the app form had removed "paymob" from store_configs.payOptions (trigger disables the gateway on re-seal; SQL re-enable does not re-sync payOptions) — added paymob for the test, then restored the original ["instapay","vodafone_cash","cash"]. Gateway row left enabled=true as before.
Cleanup after capture: order set back to unpaid + paymob_order_id null; store_open=false. The payment row is kept as a record (disclosed).
Notes: the old scratch file /tmp/test_hmac_secret.txt held a STALE hmac value (the re-save on 17:11 sealed the vault's correct HMAC) — removed; correct secret lives only in vault entry "Paymob HMAC (Orderly test)". Vault login "Paymob (Orderly sandbox)" failed dashboard sign-in (LOGIN-401): password stale, needs refresh next time dashboard access is required.
Evidence: screenshot /downloads/cloud-browser-20261203-153021.png (track page paid); replay body /tmp/replay_body.json; response {"result":"duplicate"}.

## 2026-12-03 ~17:35 EET — Round-3 verdict: all five items PASS; audit items registered
- ChatGPT round-3: Paymob 4 FAIL 89 → PASS 96. Both reviewers now pass all five items. "Release now: YES" for Paymob 4 as an audit item only — explicitly NOT overall production-readiness approval.
- Registered on the internal list (board frozen, no status flips): (1) medium — seller_gateways_touch reseal desync of store_configs.payOptions (atomic fix or explicit acceptance + regression test); (2) original-callback + replay logs retained in docs/evidence/paymob-round3/; (3) stale Paymob dashboard vault credential (LOGIN-401) needs Ahmed's refresh; (4) test payment rows marked as evidence — order_payments review_state='kept' on all five test rows (900000001/2/4, 587368765, 587380490). Carried from round 2: negative cross-seller RLS test + RPC bypass check, vault ACL/audit/rotation plan, composite-FK audit query review, real load test (already registered, waiting on Ahmed's traffic number).

## 2026-12-03 ~17:38 EET — 0131: atomic payOptions sync for gateway enable flips (ChatGPT audit item 1)
- Migration 0131 adds seller_gateways_sync_pay_options (AFTER UPDATE WHEN enabled changed + AFTER INSERT): any enable/disable of a gateway — app, SQL ops, or the re-seal auto-disable — adds/removes it in store_configs.payOptions in the same transaction. Plain AFTER UPDATE (not OF enabled) so a BEFORE-trigger flip (re-seal) also fires it. security definer, search_path pinned, execute revoked from public/anon/authenticated. Both-directions compatible: old code never touches it; the app's own syncPayOption writes the same final state (idempotent).
- Regression: scripts/gateway-payoptions-sync-check.mjs (9 checks, incl. the exact original desync: SQL re-enable after re-seal). Full test:db chain green incl. rls-two-merchants 80/80. package.json: test:payoptions-sync added to test:db.
- Live on prod: 0131 applied (schema_migrations=131). Verified on test seller 3: SQL disable → payOptions unchanged; SQL re-enable → paymob auto-added (previously stayed missing). Final state: gateway enabled=true with paymob present in payOptions — the correct synced state (store stays closed, no buyer impact).

## 2026-12-03 ~17:41 EET — Live cross-seller RLS negative test (ChatGPT/Gemini deduction item) + CI fix
- Live negative test on prod: test seller 3 (fresh real JWT, in-page auth) vs sellers 2a858b03 (286 orders) and c23a9e8b. All PostgREST reads → 0 rows (own orders visible: 3); cross-seller PATCH → 200 [] no effect (target verified unchanged); RPC with valid args: review_order accept/reject → order_not_found, seller_mark_refund_state → forbidden, admin_stats → forbidden. Evidence: docs/evidence/rls-cross-seller/README.md. This answers the Shopify-11 deduction (RLS negative tests missing).
- CI fix: exchange-checks "tests" job failed on 73540ae — src/tests/migrations-register.test.ts requires 0130's backfill insert to cover every migration file; 0131 was missing. Added ('0131','gateway_payoptions_sync') to 0130's backfill (on-conflict no-op; prod already has the row). Full vitest 470/470 green. Commit e18ef87.

## 2026-12-03 ~17:44 EET — Composite-key review of the all-FK audit query (ChatGPT audit item)
- Finding on the query itself: a naive "index whose columns equal the FK columns" check under-reports — it missed 11 FKs that ARE covered by composite indexes with the FK column(s) leading (e.g. products_seller_idx(seller_id, created_at), platform_connections_pkey(seller_id, platform), help_messages_ticket_idx(ticket_id, created_at)). Corrected audit compares each index's LEADING columns against the FK columns.
- Result on prod: all 33 foreign keys have a covering index with the FK columns leftmost. No gaps; no new indexes needed. Composite coverage is intentional (lookup + recency ordering in one index).

## 2026-12-03 17:55 EET — round-4 evidence: RLS policy dump + login sequence
- docs/evidence/rls-policies-prod.md committed (eecd688): 41 verbatim pg_policies definitions + table ACLs + column privileges (seller_gateways sealed column excluded from authenticated SELECT).
- Shopify login-sequence evidence assembled: docs/evidence/shopify-login-sequence-round4.md + 12 screenshots (verified 16:45-17:15 run incl. 2SV method list and Authenticator-enrolled settings page; fresh-profile re-run 17:47-17:53 confirming 2SV enforcement).
- Fresh-profile Google re-auth withheld the alternate-method list (risk engine demanded SMS to account phone), so the code-entry screen was not re-captured; the 17:14 verified login completed through the vault Authenticator code.
- Hygiene: destroyed the 16:59 TOTP enrollment QR screenshot (secret-bearing); not evidence.
- Note: config-c saving browser was held by the reviewer-bridge task at 17:53; code-entry screen can be re-captured there later if reviewers still want it.

## 2026-12-03 18:13 EET — 11.1 fix LIVE + verified on prod (ChatGPT round-4 High)

- Migration 0132 applied to prod: REVOKE UPDATE(enabled) on seller_gateways from authenticated; new security-definer RPC set_gateway_enabled(p_gateway, p_enabled) re-checks auth.uid(), active seller, row existence, sealed non-empty.
- App switched to the RPC (src/app/actions/gateways.ts setGatewayEnabledAction); deployed ~18:04.
- Regression suite scripts/gateway-enable-rpc-check.mjs (13/13) wired into test:db; test:db now includes every PG suite CI runs (admin-gate-reverse, rating-token, settings-audit, round12) after b59f000 failed CI on a suite outside test:db; 570481b CI green.
- Live verification on prod as seller 3 (18:12): direct PATCH seller_gateways {enabled:false} → 403 (42501), enabled stayed true; RPC disable → enabled=false and payOptions dropped paymob (0131 trigger sync); RPC enable → enabled=true and payOptions restored. Original state fully restored.
- Seller-3 login broke mid-verification: root cause was a stale anon key hand-transcribed in the probe script, not the password — but the vault password had also gone stale since 17:41, so the password was reset (new random 26-char, vaulted, copy_url sent to parent) before the real cause was found. Probe scripts now read the anon key from .env.local.
- Registered on the problems list for Ahmed: reviewer items 11.2 (orders payment_status direct update intent) and 11.3 (instant seller self-activation intent) — open, with analysis + recommendation each.
- Extended docs/evidence/rls-policies-prod.md with the reviewer-requested schema metadata: FORCE RLS status (none; owners never used by app), table owners, the single view, function security-definer + EXECUTE inventory, sequences, default privileges.

## 2026-12-03 18:45 EET — round-6 verdict follow-up (asks 1-4) + 0133
- Migration 0133 (payment guard now also covers Paymob-bound orders with no payment row) applied to prod; regression scripts/payment-guard-intention-check.mjs 7/7 in test:db; test:db and vitest green locally (gateway-enable-rpc and the new script now close their pg connections, which fixed a non-zero exit).
- docs/evidence/round7-evidence.md: payment guard bodies + direct/RPC bypass tests on prod (rolled back), sellers.status default/triggers/grants, assert_admin_aal2/is_admin bodies, full definer inventory (128), supabase_admin default-privilege findings.
- Default-privileges draft renamed docs/proposed/0134_default_privileges.sql, still NOT applied (waits on Ahmed). postgres cannot alter supabase_admin defaults (permission denied); no app object is owned by supabase_admin.

## 2026-12-03 ~20:55 EET — 0134–0137 live on prod + round-8 fixes (D-1, D-2, 11.3-1, UX)
- 0134 gateway_enable_verified, 0135 seller_pending_review, 0136 orders_pending_error, 0137 gateway_enable_lock all applied to prod (schema_migrations through 137). Privileges draft renumbered docs/proposed/0138_default_privileges.sql — NOT applied; waits on Ahmed's explicit yes (live numbers must stay contiguous).
- D-1: set_gateway_enabled_verified reads the gateway row FOR UPDATE (0137). Prod pg_proc md5 before d86211c6…/for_update false → after 8c15fff9…/true; EXECUTE service_role only. Concurrency block in scripts/gateway-enable-rpc-check.mjs: 20/20.
- D-2: src/lib/gateways/validate.ts unsealGatewaySecrets validates the decrypted payload against the Paymob credential schema; src/tests/gateway-validate.test.ts 4 cases; live UI disable/enable of Paymob on seller 3 verified post-deploy (enabled=true, payOptions contains paymob).
- 11.3-1: scripts/seller-pending-check.mjs 29/29 — pending-seller tests for list_open_products, capture_lead, get_quote_data, submit_store_order (store_not_found), save_platform_connection, save_platform_pull (both bad_input for pending, store nothing) + active-seller controls (commit 533924b, test-only).
- UX: 0136 orders_before_insert raises seller_pending for pending sellers; app messages in orders.ts/store.ts; banner on every dashboard page with readable colour in dark+light (screenshots /downloads/banner-dark.png, banner-light.png, pending-banner.png).
- CI: green through 533924b (72a18be, 5275e4d, dd92ab1 all success). Deployed through dd92ab1 ~20:47, health ok.
- Live admin approve test: blocked at mandatory admin TOTP. DB shows the only admin is orderlyeg.app@gmail.com (664a1137-…); the vault's site TOTP belongs to the old non-admin aassddff… account (two fresh codes rejected). Email fallback is disabled by design (require_totp ON). Asked Ahmed (via parent) for one current authenticator code; seller 3 restored to status=active meanwhile (verified).

## 2026-12-03 ~21:05 EET — TikTok launch-checklist audit: all 6 already exist (nothing missing)
1. Bot protection on signup/login/support chat: EXISTS via rate limiting + same-origin (no CAPTCHA): signup burst 3/10s + 30/hr per IP and per email; help ticket open 3/10min per client + sameOrigin 403; signin below.
2. Login attempt limiting/lockout: EXISTS — signInAction -> limitSensitive("signin", 8/IP + 10/account, 15 min) + auditSignin(failed|limited) (auth.ts:145).
3. CORS: safe — zero Access-Control headers anywhere (browser same-origin default); webhooks are server-to-server: per-merchant secret URL token + HMAC/shared-secret verify + 300/120 per-min limits + 200KB body cap + 404 on malformed token.
4. Raw DB/server errors never shown: auth translate() maps to Arabic generics; actions match internal codes by substring then return Arabic messages; zod issues are authored Arabic. Swept src/app/api + src/app/actions for .message reaching responses: none.
5. npm audit: 0 vulnerabilities (prod and full).
6. .env in git history: CLEAN — exact-path history empty; only .env.example (10 placeholder keys, no secret-shaped values); .env/.env.local gitignored.
Per Ahmed's rule (add only what is missing): nothing went on the fix list; the 6 provisional board items were removed. Board re-rendered landscape 4500x3216 (7 columns, larger type) via headless Chrome.

## 2026-12-03 21:24 EET — seller_is_active() pending-as-active: decided, keep as is
Question (raised 20:54): seller_is_active() treats status 'pending' as active, so active→pending sellers keep access to existing orders/items. Relayed to Ahmed; parent relayed back 21:23: "Ahmed said do what you see right, so no policy change. Keep as is." Decision: intended behavior, policies unchanged. No code or policy edit made.

## 2026-12-03 21:28 EET — 0138 applied to prod + evidence pack + admin approve live test PASSED
0138 (default privileges tighten) applied to prod 21:22 EET after full local gates (vitest 486/486, test:db 26/26). Prod verified: new-object probe all-false, existing grants intact, schema_migrations 0138 present, health ok. CI 2c2ec34 + 67684a1 success. Evidence for ChatGPT's two -1s captured on prod (postgres is the only object owner in public; supabase_admin owns 0 objects and its defaults are not alterable: permission denied; rollback SQL proven live inside a rolled-back txn with full privilege matrix). Admin approve live test PASSED: aal2 via Ahmed's TOTP, seller 3 pending -> approved via admin UI -> active, DB-verified, no residue.

## 2026-12-03 21:39 EET — Shopify 12 re-verified live (fresh login, no passkey, no ban)
Fresh cookieless run: Shopify -> Google full-identifier -> vault password -> 2SV Google Authenticator (vault totp_code, accepted first try) -> one extra Google risk SMS to **68 (Ahmed approved send, relayed code) -> admin.shopify.com/store/orderly-pii-test landed 21:39:01. Screenshot /downloads/cloud-browser-20261203-193926.png. Pack: /downloads/PACK-shopify12-fresh-login.txt. Item stays "awaiting" for reviewer confirmation.
- 22:14 shopify item 12 round 3: runs E+F (both fresh, TOTP accepted, no SMS; SMS greyed out in both). SMS tally 1/4 fresh runs. Round-3 pack written (owner acceptance "تمام براحتك" msg 55573832 + "do what they want" 22:02, threat model, observable vault facts only, recovery ladder, backup-codes recommendation NOT executed). Sent with 3 screenshots.
- 22:17 shopify item 12 round 3 finished: run G recorded as timestamped MP4 (8 frames, EET banners). Pack updated with run G, recording section, verdict mapping (ChatGPT 62 / Gemini 89). Sending pack + video + frames.

- 22:55 EET: بند مفتوح جديد على البورد: أكواد استرداد احتياطية (backup codes) لحساب جوجل التجريبي orderlyeg.app@gmail.com (أمر أحمد 55802625). لا تغيير في أي حالة أخرى.

- 2026-12-04 05:45 EET: board marked by Ahmed order: item 11 closed (14 rows added as section item11), security 19 and db 9 flipped to fixed (0138 / 64ac538, re-verified live). Register now 69 fixed, 10 awaiting, 8 partial, 33 open, 120 items. Image /downloads/orderly-board-v10.1.54.png.

- 2026-12-04 05:55 EET: 8 more items closed on live proof (db 5/7/8, payments 4/5/7/8/10). Register 77 fixed, 2 awaiting, 8 partial, 33 open (120). Phone board: docs/render-board-mobile.py -> /downloads/orderly-board-phone.png.
