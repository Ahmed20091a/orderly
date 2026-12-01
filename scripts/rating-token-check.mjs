/** Rating-token generation + consumption proofs on real PostgreSQL:
 *  entropy and hashing at rest, atomic single-use consumption, concurrent replay,
 *  expiry, wrong/malformed tokens, archived rows, and the retired pre-token overload. */
import { startServer, stopServer, freshDb, connect, actAs, createSuite } from "./lib/pg-harness.mjs";
import { createHash } from "node:crypto";

const suite = createSuite("rating-token");
await startServer();
const db = await freshDb();
const o = db.owner;
const svc = await connect(db.url);
await actAs(svc, { role: "service_role" });

const sha = (t) => createHash("sha256").update(t).digest("hex");
const submit = async (rating = null) =>
  (await svc.query("select * from public.submit_feedback_v2('تجربة', $1::smallint, 'visitor', 'اختبار', '')", [rating])).rows[0];
const consume = (k, id, token, rating = 5) =>
  k.query("select public.rate_feedback($1, $2::smallint, $3) r", [id, rating, token]).then((x) => x.rows[0].r);

// generation: 24 random bytes (48 hex), only the SHA-256 hash reaches the table
const f = await submit();
suite.check("token is 48 lowercase hex chars (24 random bytes)", /^[0-9a-f]{48}$/.test(f.rating_token), f.rating_token?.length);
const stored = (await o.query("select rating_token_hash, rating is null as unrated, rating_token_expires_at > now() as valid from public.feedback where id=$1", [f.id])).rows[0];
suite.check("at rest only the SHA-256 of the token is stored", stored.rating_token_hash === sha(f.rating_token) && stored.rating_token_hash !== f.rating_token);
suite.check("a fresh token starts unrated with a future expiry", stored.unrated === true && stored.valid === true);

// atomic consumption and single use
suite.check("valid token consumes: true", (await consume(svc, f.id, f.rating_token)) === true);
suite.check("immediate replay of the same token: false", (await consume(svc, f.id, f.rating_token)) === false);
const rating = (await o.query("select rating from public.feedback where id=$1", [f.id])).rows[0].rating;
suite.check("the rating landed exactly once", rating === 5, `rating=${rating}`);

// concurrent replay: two connections race the same token, exactly one wins
const g = await submit();
const [k1, k2] = await Promise.all([connect(db.url), connect(db.url)]);
await actAs(k1, { role: "service_role" });
await actAs(k2, { role: "service_role" });
const [r1, r2] = await Promise.all([consume(k1, g.id, g.rating_token, 4), consume(k2, g.id, g.rating_token, 4)]);
suite.check("concurrent replay: exactly one of two races consumes", [r1, r2].filter(Boolean).length === 1, `${r1} | ${r2}`);
await k1.end(); await k2.end();

// wrong token, malformed token, bad ratings
const h = await submit();
const wrong = "0".repeat(48);
suite.check("a well-formed but wrong token: false", (await consume(svc, h.id, wrong)) === false);
suite.check("a malformed token: false", (await consume(svc, h.id, "not-a-token")) === false);
suite.check("rating below range: false", (await consume(svc, h.id, h.rating_token, 0)) === false);
suite.check("rating above range: false", (await consume(svc, h.id, h.rating_token, 6)) === false);
suite.check("the row is still consumable after those refusals", (await consume(svc, h.id, h.rating_token)) === true);

// expiry is enforced
const x = await submit();
await o.query("update public.feedback set rating_token_expires_at = now() - interval '1 minute' where id=$1", [x.id]);
suite.check("an expired token: false", (await consume(svc, x.id, x.rating_token)) === false);

// archived rows cannot be rated even with the right token
const a = await submit();
await o.query("update public.feedback set archived_at = now() where id=$1", [a.id]);
suite.check("an archived row refuses the right token: false", (await consume(svc, a.id, a.rating_token)) === false);

// the retired pre-token overload is dropped (0097) and must never be reintroduced:
// this is the CI assertion that fails if the 2-argument signature ever comes back
const legacy = await svc.query(`select count(*)::int n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname = 'rate_feedback' and p.pronargs = 2`);
suite.check("legacy overload rate_feedback(uuid, smallint) is dropped and stays dropped", legacy.rows[0].n === 0, `2-arg signatures present: ${legacy.rows[0].n}`);
const current = await svc.query(`select count(*)::int n from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname = 'rate_feedback' and p.pronargs = 3`);
suite.check("the token-based rate_feedback(uuid, smallint, text) overload is the only one deployed", current.rows[0].n === 1, `3-arg signatures present: ${current.rows[0].n}`);

await svc.end();
await o.end();
await stopServer();
suite.finish({ database: "embedded" });
