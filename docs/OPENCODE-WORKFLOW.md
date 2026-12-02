# OpenCode as a teammate: branch workflow

Owner decision (Ahmed, via Main, Dec 2): OpenCode works on the project through GitHub branches. Nothing from OpenCode goes live directly.

## Rules
1. Branches are named `opencode/<topic>` (for example `opencode/harden-help-route`). One topic per branch.
2. No push to `main`, no deploy, no database change, no change to `.github/workflows/`, and no secrets in any commit, issue or chat. A guard workflow fails any `opencode/**` push that touches workflows.
3. Every branch is reviewed by the Orderly builder: read the diff, run tsc and the test suite, run a security review of the diff, test on staging with phone and PC screenshots, then merge and publish. Only the builder merges and publishes.
4. Database changes are proposed as a new migration file only. The builder applies them and checks they stay compatible with the deployed code in both directions.
5. Only real problems are fixed: exploitable issues, anything affecting users or money. Noise findings get a one-line "skipped because" note.
6. Free tools only. No purchases, domains or paid plans.

## What OpenCode needs
- Repository: https://github.com/Ahmed20091a/orderly (private). Two ways, the owner picks one:
  a) Add the OpenCode GitHub account as a collaborator with Write access. Honest limit: GitHub branch protection is not available for a private repo on a free account, so Write access technically allows pushing to main. The builder checks `git log main` after every session, and the rule above is the control.
  b) No repo access: OpenCode receives the sanitized pack and returns patches as text or a file. The builder applies them to a branch. Safer, a little slower.
- Local setup on its side: Node 22, `npm ci`, `npm run test` (vitest) and `npx tsc --noEmit`. It needs no environment file. Tests run without secrets.
- Never share: `.env*`, Supabase keys, DB passwords, the Vercel or GitHub tokens, mail keys, backup keys. Use the vault link flow for any secret the owner must supply.

## Review checklist (builder)
- Diff touches only the topic. No new dependency without a reason.
- Auth and role checks stay on the server. No new redirect parameter without a same-origin allow-list and tests.
- Inputs validated on the server. RLS kept on. SECURITY DEFINER functions pin search_path with pg_temp last.
- tsc clean, tests pass, CI green on the branch, staging screenshots, then publish with rollback ready.
