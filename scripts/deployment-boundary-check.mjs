/** Post-deploy boundary check (reviewer round 5, item: unintended public origin).
 *  The public alias must answer 200. Every OTHER deployment hostname must sit behind
 *  Vercel Authentication: GET answers 302 (SSO redirect) or 401, POST answers 401/403.
 *  Any deployment URL that serves the app publicly (200) fails the check loudly.
 *
 *  Usage:
 *    node scripts/deployment-boundary-check.mjs <deployment-url> [more deployment urls...]
 *    ALIAS=https://orderly-eg.vercel.app node scripts/deployment-boundary-check.mjs ...
 *
 *  Run after every production deploy against the new deployment URL. */

const alias = (process.env.ALIAS ?? "https://orderly-eg.vercel.app").replace(/\/$/, "");
const deployments = process.argv.slice(2).map((u) => u.replace(/\/$/, ""));

let failed = false;
const check = (ok, label, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  - ${detail}` : ""}`);
  if (!ok) failed = true;
};

const probe = async (url, init) => {
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15000), ...init });
    return res.status;
  } catch (e) {
    return `error: ${e?.message ?? e}`;
  }
};

const aliasGet = await probe(`${alias}/`);
check(aliasGet === 200, `public alias ${alias} answers 200`, `got ${aliasGet}`);

if (deployments.length === 0) {
  console.log("NOTE  no deployment URLs passed; only the alias was checked.");
}

for (const url of deployments) {
  const get = await probe(`${url}/`);
  const post = await probe(`${url}/api/webhooks/paymob/00000000-0000-0000-0000-000000000000`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  const getProtected = get === 302 || get === 401 || get === 403;
  const postProtected = post === 302 || post === 401 || post === 403;
  check(getProtected, `${url} GET is behind Vercel Authentication`, `got ${get}`);
  check(postProtected, `${url} POST is behind Vercel Authentication`, `got ${post}`);
}

process.exit(failed ? 1 : 0);
