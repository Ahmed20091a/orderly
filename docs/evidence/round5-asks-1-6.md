# Round-5 evidence (ChatGPT asks 1-6), 2026-12-03

1. Post-0132 dump: docs/evidence/rls-policies-prod-post0132.md (taken after 0132, the 18:04 deploy and the 18:12 live test).
2. Default privileges: migration drafted at docs/proposed/0133_default_privileges.sql, NOT applied. It only changes future objects and needs Ahmed's approval (global DB posture). Current default ACLs are in section G of the post-0132 dump.
3. Function bodies: docs/evidence/definer-function-bodies-prod.md (34 functions). Auth-check map: every admin_* and help_admin_* function calls assert_admin_aal2 or admin_access/is_admin; review_order, seller_mark_refund_state, set_store and set_gateway_enabled check auth.uid(). Exceptions by design: admin_session_id (invoker helper), update_order_details (SECURITY INVOKER, so RLS applies), admin_totp_enrolled (no caller check, EXECUTE is service_role only, see its ACL in section F).
4. Arbitrary ciphertext in sealed, tested on prod inside a rolled-back transaction as the authenticated seller 3 (real row restored: length 224, enabled=true):
   - authenticated can write junk to sealed (column grant exists by design, sealed travels through the client after /api/gateways/seal): UPDATE 1.
   - seller_gateways_touch forces enabled=false on that write.
   - set_gateway_enabled(true) then SUCCEEDS on junk: the RPC checks non-empty only. It does NOT reject. Stated plainly.
   - Why this is not an escalation: sealed is AES-256-GCM with a server-only key and the gateway id as AAD. Junk, a blob under another key, a blob bound to another gateway, and a bit-flipped real blob all fail unseal (src/tests/seal-forgery.test.ts, 5/5). pay/start returns failure when unseal is null, so the worst outcome is the seller breaking their own gateway. No credential can be forged.
   - Open option if the reviewer wants a hard DB rejection: move sealed writes behind a service-role-only path (app change plus migration). Not done, awaiting direction.
5. Count: 35 base tables, 35 with RLS, plus 1 view (platform_settings_public) = 36 relations. The earlier "34/34" was wrong (stale before newer tables) and the ACL list's 35 entries are the tables; the view is listed separately. See section B of the post-0132 dump.
6. 12.1 code-entry screen and wrong-code test: blocked. Google withholds the alternate-method list on every fresh or trusted session (two retries). A wrong-code test needs the same screen, and repeated bad codes risk locking the account. Needs Ahmed to decide whether to attempt from his own device.
