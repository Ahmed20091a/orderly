# Orderly — security audit 2026-12-05 (free tooling, internal)

Owner instruction: treat ourselves as the substitute for a security firm and do the job properly,
with zero spend. This document records what was actually executed on 2026-12-05, what each check
returned, and what is still open. It is an internal, tool-assisted audit. It is NOT a legally
independent review, and security item 12 stays `accepted` in `docs/PROBLEM-REGISTER.json`.

Constraints honoured: read-only against production; no code, database or setting was changed to
improve a score; no paid plan, no sign-up, no account created.

## 1. Outside-in scanning (live site)

| Tool | Coverage | Result | Evidence |
|---|---|---|---|
| securityheaders.com | 6 browser security headers | **A+** — CSP (nonce + strict-dynamic, frame-ancestors none), HSTS preload 2y, XFO DENY, nosniff, referrer-policy, permissions-policy | `raw-headers.txt` |
| Qualys SSL Labs | TLS per edge IP | **A+** (216.198.79.67: TLS1.2/1.3, HSTS present, no warnings); **A** (64.29.17.67: HSTS header absent on its 403 edge response) | `ssl-labs-summary.md` |
| hstspreload.org API | preload list | `preloaded` | `hsts-preload.json` |
| ProjectDiscovery nuclei | misconfiguration, exposures, headers, ssl, tech, dns templates | no actionable findings; only Vercel wildcard-DNS noise | `nuclei-tagpass.jsonl`, `nuclei-targeted.jsonl` |
| Mozilla HTTP Observatory | header score + grade | **Inconclusive** — the MDN-hosted report page rendered empty for an anonymous scan; the old observatory.mozilla.org API paths now 404. Not counted as a pass. | — |
| Sucuri SiteCheck | malware / blacklist | not completed in this pass | — |
| OWASP ZAP baseline | active baseline DAST | not completed in this pass (no Docker in the runner; ZAP needs Java 17, runner has Java 11) | — |

## 2. Code and dependency scanning (repo, public)

| Tool | Coverage | Result | Evidence |
|---|---|---|---|
| npm audit (lockfile only) | 463 deps | 1 low, 0 moderate/high/critical — minimatch cache-key advisory, dev path | `npm-audit.json`, `npm-audit-summary.md` |
| OSV-Scanner 2.0.2 | 452 locked packages against OSV | 1 low, same minimatch advisory | `osv-scanner.json` |
| Semgrep OSS (p/nextjs, p/typescript, p/secrets, p/owasp-top-ten) | 117 rules, 255 files | 1 error-severity finding — see F-1 | `semgrep.json`, `semgrep-summary.md` |
| GitHub CodeQL / Dependabot alerts | — | not enabled on the repo; enabling either is a repo-settings change, left for the owner's decision (no billing risk on a public repo, but still a settings change) | — |

## 3. Findings from this pass

**F-1 (medium, code) — AES-GCM decrypt without explicit authentication-tag length.**
`src/lib/gateways/seal.ts:28` calls `createDecipheriv("aes-256-gcm", …)` with no `authTagLength`.
Node then accepts any tag length, so a truncated tag is verified instead of rejected, which weakens
the integrity guarantee on sealed gateway credentials. Trigger: an attacker who can write a sealed
value (the `authenticated` role may write the `sealed` column) and also control the ciphertext can
trade forgery difficulty down. Impact is bounded because the key is server-side and AAD binds the
gateway name, so the realistic outcome is a failed unseal, not credential disclosure.
Fix: pass `{ authTagLength: 16 }` to `createDecipheriv` and reject tags that are not 16 bytes.
Status: not yet applied — needs a code change plus the test suite and a deploy.

**F-2 (low, infrastructure) — one Vercel edge IP answers 403 without HSTS.**
64.29.17.67 returned no `strict-transport-security` header on its 403 edge response while the app
edge (216.198.79.67) returns the full header set. That is Vercel's edge, not application code; the
domain is on the preload list, so browsers still force HTTPS. No action available on our side.

**F-3 (informational) — dev-only dependency advisory.** minimatch <=11.0.9 via the dev tree; no
production path identified. Fix lands with the next dependency bump.

## 4. What this does not cover

The application-level review the owner asked for — authentication and session handling, the admin
AAL2 gate, authorization on every server action and route, RLS per table, uploads, the support chat,
payment and order state transitions, secret handling, error paths that could leak data, rate
limiting, supply chain and deploy configuration — is the next stage and is not finished here.
Existing internal evidence already covers part of it (`docs/security-function-audit.md`,
`docs/security-live-function-match.md`, `docs/evidence/rls-cross-seller/`,
`docs/evidence/rls-policies-prod.md`). The remaining review will land as its own findings, with
severity, trigger, evidence and fix-or-decision per item.

---

## Appendix — raw artifacts captured 2026-12-05

### Raw response headers (https://orderly-eg.vercel.app/ , 20:47 UTC)
```
HTTP/2 200 
age: 0
cache-control: private, no-cache, no-store, max-age=0, must-revalidate
content-security-policy: default-src 'self'; script-src 'self' 'nonce-NzBmOTYwMjQtNmFlMi00MTkxLWJjNDctYWVmZjcyZTFkZTA0' 'strict-dynamic'; style-src 'self' 'nonce-NzBmOTYwMjQtNmFlMi00MTkxLWJjNDctYWVmZjcyZTFkZTA0'; style-src-attr 'none'; img-src 'self' data: blob: https://www.codehype.ai https://www.scrolllaunch.com; font-src 'self' data:; connect-src 'self' blob: https://*.supabase.co wss://*.supabase.co; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; report-to csp; report-uri /api/csp-report; upgrade-insecure-requests
content-type: text/html; charset=utf-8
cross-origin-opener-policy: same-origin-allow-popups
date: Sat, 05 Dec 2026 20:47:11 GMT
link: </_next/static/media/01f0c602c274ea55-s.p.woff2>; rel=preload; as="font"; crossorigin=""; nonce="NzBmOTYwMjQtNmFlMi00MTkxLWJjNDctYWVmZjcyZTFkZTA0"; type="font/woff2", </_next/static/media/350b852752f8489d-s.p.woff2>; rel=preload; as="font"; crossorigin=""; nonce="NzBmOTYwMjQtNmFlMi00MTkxLWJjNDctYWVmZjcyZTFkZTA0"; type="font/woff2"
permissions-policy: camera=(), microphone=(), geolocation=()
referrer-policy: strict-origin-when-cross-origin
reporting-endpoints: csp="/api/csp-report"
server: Vercel
strict-transport-security: max-age=63072000; includeSubDomains; preload
vary: rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch
x-content-type-options: nosniff
x-frame-options: DENY
x-matched-path: /
x-permitted-cross-domain-policies: none
x-vercel-cache: MISS
x-vercel-id: pdx1::lhr1::p9m8r-1796503630839-661f7e56ed58

```

### SSL Labs summary
# Qualys SSL Labs — orderly-eg.vercel.app
Scanned: 1796502856492 (epoch ms), test status READY

Shareable report: https://www.ssllabs.com/ssltest/analyze.html?d=orderly-eg.vercel.app&hideResults=on

## Endpoint 216.198.79.67 — grade A+
- status: Ready; isExceptional=True; hasWarnings=False
- protocols: TLS 1.2, TLS 1.3
- HSTS: max-age=63072000; includeSubDomains; preload (status=present)
- HTTP status on test request: 200; server: Vercel

## Endpoint 64.29.17.67 — grade A
- status: Ready; isExceptional=False; hasWarnings=False
- protocols: TLS 1.2, TLS 1.3
- HSTS: absent (status=absent)
- HTTP status on test request: 403; server: Vercel

### HSTS preload status
```json
{
  "name": "orderly-eg.vercel.app",
  "status": "preloaded",
  "bulk": false,
  "preloadedDomain": "app"
}
```

### npm audit
# npm audit (lockfile only)

- dependencies: 463 total (68 prod, 378 dev)
- critical 0, high 0, moderate 0, low 1
- finding: minimatch <=11.0.9 (dev path) — cache-key bypass advisory; no production exposure identified
- command: `npm audit --package-lock-only --json`

### Semgrep
# Semgrep OSS scan

Rules: p/nextjs, p/typescript, p/secrets, p/owasp-top-ten — 117 rules, 255 tracked files under src/.

- **ERROR** `javascript.node-crypto.security.gcm-no-tag-length.gcm-no-tag-length` at src/lib/gateways/seal.ts:28
  The call to 'createDecipheriv' with the Galois Counter Mode (GCM) mode of operation is missing an expected authentication tag length. If the expected authentication tag length is not specified or otherwise checked, the application might be tricked into verifying a shorter-than-expected authentication tag. This can be abused by an attacker to spoof ciphertexts or recover the implicit authentication

### nuclei — tag pass findings (jsonl, one line per finding)
```
{"template":"dns/wildcard-dns-detect.yaml","template-id":"wildcard-dns-detect","template-path":"/home/sandbox/nuclei-templates/dns/wildcard-dns-detect.yaml","template-encoded":"aWQ6IHdpbGRjYXJkLWRucy1kZXRlY3QKCmluZm86CiAgbmFtZTogV2lsZGNhcmQgRE5TIENvbmZpZ3VyYXRpb24gLSBEZXRlY3Rpb24KICBhdXRob3I6IHJ4ZXJpdW0KICBzZXZlcml0eTogaW5mbwogIGRlc2NyaXB0aW9uOiB8CiAgICBBIHdpbGRjYXJkIEROUyBjb25maWd1cmF0aW9uIHdhcyBkZXRlY3RlZC4gV2lsZGNhcmQgRE5TIHJlY29yZHMgY2FuIHJlc29sdmUgYWxsIHN1YmRvbWFpbnMgdG8gdGhlIHNhbWUgSVAgYWRkcmVzcywgd2hpY2ggbWF5IGluZGljYXRlIGEgY2F0Y2gtYWxsIGNvbmZpZ3VyYXRpb24uCiAgcmVmZXJlbmNlOgogICAgLSBodHRwczovL2VuLndpa2lwZWRpYS5vcmcvd2lraS9XaWxkY2FyZF9ETlNfcmVjb3JkCiAgICAtIGh0dHBzOi8vZGV2ZWxvcGVycy5jbG91ZGZsYXJlLmNvbS9kbnMvbWFuYWdlLWRucy1yZWNvcmRzL3JlZmVyZW5jZS93aWxkY2FyZC1kbnMtcmVjb3Jkcy8KICBjbGFzc2lmaWNhdGlvbjoKICAgIGN3ZS1pZDogQ1dFLTIwMAogIG1ldGFkYXRhOgogICAgbWF4LXJlcXVlc3Q6IDIKICB0YWdzOiBkbnMsd2lsZGNhcmQsZGlzY292ZXJ5CgpkbnM6CiAgLSBuYW1lOiAiM040T2lNbEh2MXh6NVBMZUZxdGhvYnZmQjRzLnt7RlFETn19IgogICAgdHlwZTogQQoKICAtIG5hbWU6ICIzTjRPaU1sSHYxeHo1UExlRnF0aG9idmZCNHMtM040T2lNbEh2MXh6NVBMZUZxdGhvYnZmQjRzLnt7RlFETn19IgogICAgdHlwZTogQQoKICAgIG1hdGNoZXJzLWNvbmRpdGlvbjogYW5kCiAgICBtYXRjaGVyczoKICAgICAgLSB0eXBlOiB3b3JkCiAgICAgICAgd29yZHM6CiAgICAgICAgICAtICJJTlx0QVx0IgogICAgICAgIHBhcnQ6IGFuc3dlcgoKICAgICAgLSB0eXBlOiByZWdleAogICAgICAgIHJlZ2V4OgogICAgICAgICAgLSAiSU5cdEFcdChbMC05XXsxLDN9XFwuWzAtOV17MSwzfVxcLlswLTldezEsM31cXC5bMC05XXsxLDN9KSIKICAgICAgICBwYXJ0OiBhbnN3ZXIKCiAgICBleHRyYWN0b3JzOgogICAgICAtIHR5cGU6IHJlZ2V4CiAgICAgICAgZ3JvdXA6IDEKICAgICAgICByZWdleDoKICAgICAgICAgIC0gIklOXHRBXHQoWzAtOV17MSwzfVxcLlswLTldezEsM31cXC5bMC05XXsxLDN9XFwuWzAtOV17MSwzfSkiCiMgZGlnZXN0OiA0YTBhMDA0NzMwNDUwMjIxMDBkZjY5ZjVmMGNkMjEyZjA4NzVjZmFiNTkwOTBkNWUxMGM0NWY4NDk0YTgyNGJhMmZhY2U1YTQ0OGI2ZjBkYzFmMDIyMDA3ZjViNThhNDM0YmIwYWU2NWZmNzY1MGJmZWYyZjA4NzdmMzFhNDIzMzg1MzVhNGJkMTJmNjk2YjM5NmQ5NTY6OTIyYzY0NTkwMjIyNzk4YmI3NjFkNWI2ZDhlNzI5NTA=","info":{"name":"Wildcard DNS Configuration - Detection","author":["rxerium"],"tags":["dns","wildcard","discovery"],"description":"A wildcard DNS configuration was detected. Wildcard DNS records can resolve all subdomains to the same IP address, which may indicate a catch-all configuration.\n","reference":["https://en.wikipedia.org/wiki/Wildcard_DNS_record","https://developers.cloudflare.com/dns/manage-dns-records/reference/wildcard-dns-records/"],"severity":"info","metadata":{"max-request":2},"classification":{"cve-id":null,"cwe-id":["cwe-200"]}},"type":"dns","host":"orderly-eg.vercel.app","matched-at":"3N4OiMlHv1xz5PLeFqthobvfB4s-3N4OiMlHv1xz5PLeFqthobvfB4s.orderly-eg.vercel.app","extracted-results":["216.198.79.3","64.29.17.3"],"request":";; opcode: QUERY, status: NOERROR, id: 63377\n;; flags: rd; QUERY: 1, ANSWER: 0, AUTHORITY: 0, ADDITIONAL: 1\n\n;; OPT PSEUDOSECTION:\n; EDNS: version 0; flags:; udp: 4096\n\n;; QUESTION SECTION:\n;3N4OiMlHv1xz5PLeFqthobvfB4s-3N4OiMlHv1xz5PLeFqthobvfB4s.orderly-eg.vercel.app.\tIN\t A\n","response":";; opcode: QUERY, status: NOERROR,
```

### nuclei — targeted pass (misconfiguration/exposures/miscellaneous, medium+)
```
(no findings)
```
