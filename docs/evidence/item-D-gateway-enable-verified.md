# Item D: gateway enable requires server-side unseal (migration 0134)
Prod: 0134 applied 7:21 EET, app deployed (health 200), commit 39a5e27.
- set_gateway_enabled is disable-only; enable raises enable_requires_server_check.
- setGatewayEnabledAction reads the sealed value with the service role, unseals (AES-GCM + AAD), then calls set_gateway_enabled_verified with the sha256.
Prod negative tests (rolled-back transaction, seller 3): D1 seller enable -> enable_requires_server_check; D2/D3 verified + sealed-read functions -> permission denied; D4 junk sealed write -> enabled=false; D5 stale hash -> sealed_changed.
Live UI test (seller 3, 7:23-7:24 EET): UI disable -> payOptions lost paymob; UI enable (real sealed value, server unseal path) -> enabled, payOptions = instapay, vodafone_cash, cash, paymob.
Tests: gateway-enable-rpc-check 17/17, test:db 24 suites, vitest 475.
