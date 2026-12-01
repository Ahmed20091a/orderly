import { beforeAll, describe, expect, it } from "vitest";
import { decideGoogle, shouldRotatePassword, type GoogleFacts } from "@/lib/google-decision";
import { createHmac } from "node:crypto";
import { INTENT_MAX_AGE, readIntent, signIntent } from "@/lib/google-intent";

const base: GoogleFacts = {
  intent: { type: "seller", mode: "login" },
  verified: true,
  state: "none",
  createdNow: false,
  linkedNow: false,
};
const f = (o: Partial<GoogleFacts>): GoogleFacts => ({ ...base, ...o });

describe("google decision", () => {
  it("refuses an unverified email and undoes what this attempt did", () => {
    expect(decideGoogle(f({ verified: false }))).toEqual({ kind: "refuse", reason: "unverified", cleanup: "none" });
    expect(decideGoogle(f({ verified: false, createdNow: true }))).toMatchObject({ cleanup: "delete_user" });
    expect(decideGoogle(f({ verified: false, linkedNow: true, state: "customer" }))).toMatchObject({ cleanup: "unlink" });
  });
  it("signs in only when the account type matches the page", () => {
    expect(decideGoogle(f({ state: "seller" }))).toEqual({ kind: "signin", as: "seller" });
    expect(decideGoogle(f({ state: "customer", intent: { type: "customer", mode: "login" } }))).toEqual({ kind: "signin", as: "customer" });
  });
  it("refuses a different account type and unlinks a Google identity just attached to it", () => {
    expect(decideGoogle(f({ state: "customer" }))).toEqual({ kind: "refuse", reason: "other_type", cleanup: "none" });
    expect(decideGoogle(f({ state: "customer", linkedNow: true }))).toEqual({ kind: "refuse", reason: "other_type", cleanup: "unlink" });
    expect(decideGoogle(f({ state: "seller", intent: { type: "customer", mode: "register" } }))).toMatchObject({ reason: "other_type" });
  });
  it("login with no account does not create one", () => {
    expect(decideGoogle(f({ createdNow: true }))).toEqual({ kind: "refuse", reason: "no_account", cleanup: "delete_user" });
  });
  it("login never continues a half-finished account either", () => {
    expect(decideGoogle(f({}))).toEqual({ kind: "refuse", reason: "no_account", cleanup: "none" });
    expect(decideGoogle(f({ linkedNow: true }))).toEqual({ kind: "refuse", reason: "no_account", cleanup: "unlink" });
  });
  it("register with no account asks for the type details", () => {
    expect(decideGoogle(f({ intent: { type: "seller", mode: "register" }, createdNow: true }))).toEqual({ kind: "choose" });
  });
  it("a half-finished account with no profile may continue only in register mode", () => {
    expect(decideGoogle(f({ intent: { type: "customer", mode: "register" } }))).toEqual({ kind: "choose" });
  });
});

describe("google intent cookie", () => {
  beforeAll(() => {
    process.env.ADMIN_CODE_PEPPER = "p".repeat(40);
  });
  it("round trips", () => {
    const now = Date.now();
    expect(readIntent(signIntent("seller", "register", "nonce-0123456789ab", now), now)).toEqual({ type: "seller", mode: "register", n: "nonce-0123456789ab" });
  });
  it("expires after the window", () => {
    const now = Date.now();
    const c = signIntent("customer", "login", "nonce-0123456789ab", now);
    expect(readIntent(c, now + INTENT_MAX_AGE * 1000 + 1)).toBeNull();
  });
  it("rejects tampering, garbage and missing values", () => {
    const c = signIntent("customer", "login", "nonce-0123456789ab");
    const [body, tag] = c.split(".");
    const forged = Buffer.from(JSON.stringify({ type: "seller", mode: "login", exp: Date.now() + 1e6, n: "nonce-0123456789ab" })).toString("base64url");
    expect(readIntent(`${forged}.${tag}`)).toBeNull();
    expect(readIntent(`${body}.AAAA`)).toBeNull();
    expect(readIntent("nonsense")).toBeNull();
    expect(readIntent(undefined)).toBeNull();
    expect(readIntent("")).toBeNull();
  });
  it("rejects extra segments and short or missing nonces", () => {
    const c = signIntent("customer", "login", "nonce-0123456789ab");
    expect(readIntent(`${c}.extra`)).toBeNull();
    expect(readIntent(signIntent("customer", "login", "short"))).toBeNull();
    const noNonce = Buffer.from(JSON.stringify({ type: "seller", mode: "login", exp: Date.now() + 1e6 })).toString("base64url");
    const mac = (b: string) => createHmac("sha256", process.env.ADMIN_CODE_PEPPER ?? "").update(`google-intent:${b}`).digest("base64url");
    expect(readIntent(`${noNonce}.${mac(noNonce)}`)).toBeNull();
  });
  it("is rejected when the secret is missing or short", () => {
    const c = signIntent("seller", "login", "nonce-0123456789ab");
    const old = process.env.ADMIN_CODE_PEPPER;
    process.env.ADMIN_CODE_PEPPER = "short";
    expect(readIntent(c)).toBeNull();
    process.env.ADMIN_CODE_PEPPER = old;
  });
});

describe("password of an account that Google just confirmed", () => {
  it("is replaced only when Google was linked to an older account and the address became confirmed in that same login", () => {
    expect(shouldRotatePassword({ linkedNow: true, confirmedNow: true })).toBe(true);
    expect(shouldRotatePassword({ linkedNow: true, confirmedNow: false })).toBe(false);
    expect(shouldRotatePassword({ linkedNow: false, confirmedNow: true })).toBe(false);
    expect(shouldRotatePassword({ linkedNow: false, confirmedNow: false })).toBe(false);
  });
  it("is replaced when a fresh Google identity appears next to a password identity, whatever the account age", () => {
    expect(shouldRotatePassword({ linkedNow: false, confirmedNow: false, identityFresh: true, otherIdentity: true })).toBe(true);
    expect(shouldRotatePassword({ linkedNow: false, confirmedNow: false, identityFresh: true, otherIdentity: false })).toBe(false);
    expect(shouldRotatePassword({ linkedNow: false, confirmedNow: false, identityFresh: false, otherIdentity: true })).toBe(false);
  });
});

import { readFileSync } from "node:fs";
describe("google callback ownership guard (source)", () => {
  const src = readFileSync("src/app/auth/callback/route.ts", "utf8");
  it("rotates the password of an older account that this Google login just confirmed", () => {
    expect(src).toContain("shouldRotatePassword");
    expect(src).toContain("randomBytes(32)");
  });
  it("detaches the Google identity when the rotation fails, so a retry cannot skip it", () => {
    const i = src.indexOf("const rotationFailed");
    expect(i).toBeGreaterThan(0);
    const block = src.slice(i, i + 400);
    expect(block).toContain("unlinkIdentity");
    expect(block.indexOf("unlinkIdentity")).toBeLessThan(block.indexOf('refuse("failed")'));
    // every rotation-failure exit goes through it
    const uses = src.split("return rotationFailed()").length - 1;
    expect(uses).toBeGreaterThanOrEqual(2);
  });
  it("a refused login still rotates a password this Google login just confirmed", () => {
    // the refuse branch used to return before the rotation block: a wrong-page login confirmed the address and left the password intact
    const refuseAt = src.indexOf('if (outcome.kind === "refuse")');
    const rotateAt = src.indexOf("if (mustRotate && !(await rotateNow()");
    const unlinkAt = src.indexOf('const unlinked = await supabase.auth.unlinkIdentity');
    expect(refuseAt).toBeGreaterThan(0);
    expect(rotateAt).toBeGreaterThan(refuseAt);
    expect(unlinkAt).toBeGreaterThan(rotateAt);
    // a failed delete_user still neutralises the account
    expect(src).toContain("const rotated = await rotateNow()");
    expect(src).toContain('p_reason: "cleanup_failed"');
  });
  it("fails closed on state and marker errors instead of treating them as clean", () => {
    const stateErr = src.indexOf('if (state.error) return refuse("failed")');
    const outcomeAt = src.indexOf("decideGoogle({");
    expect(stateErr).toBeGreaterThan(0);
    expect(stateErr).toBeLessThan(outcomeAt);
    expect(src).toContain('if (owes.error) return refuse("failed")');
  });
  it("treats an unclearable marker and a failed unlink as failures, not success", () => {
    // supabase-js resolves with { error }; .catch would never fire
    expect(src).toContain("const cleared = await serviceRpc");
    expect(src).toContain("if (cleared.error || cleared.data !== true) return false;");
    const unlinkAt = src.indexOf("const unlinked = await supabase.auth.unlinkIdentity");
    const guardAt = src.indexOf("if (unlinked.error)");
    expect(unlinkAt).toBeGreaterThan(0);
    expect(guardAt).toBeGreaterThan(unlinkAt);
    expect(src.indexOf('return refuse("failed")', guardAt)).toBeGreaterThan(guardAt);
  });
  it("the daily job runs rotations before the digest and reports their failure", () => {
    const cron = readFileSync("src/app/api/cron/daily/route.ts", "utf8");
    const rotAt = cron.indexOf("list_pending_google_rotations");
    const digestAt = cron.indexOf("OWNER_NOTIFY_EMAIL");
    expect(rotAt).toBeGreaterThan(0);
    expect(rotAt).toBeLessThan(digestAt);
    expect(cron).toContain("rotations.failed === 0");
  });
  it("writes a persistent marker before rotating, clears it only after success, and honours an existing marker", () => {
    const a = src.indexOf('"set_google_rotation", { p_user: user.id, p_pending: true }');
    const b = src.indexOf("updateAuthUser(");
    const c = src.indexOf('"finish_google_rotation", { p_user: user.id, p_token: token }');
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
    expect(src).toContain("google_rotation_pending");
    expect(src).toContain("marked.error");
  });
  it("the daily job finishes stuck rotations and clears the marker only on success", () => {
    const cron = readFileSync("src/app/api/cron/daily/route.ts", "utf8");
    expect(cron).toContain("list_pending_google_rotations");
    expect(cron.indexOf("updateAuthUser")).toBeLessThan(cron.indexOf("finish_google_rotation"));
  });
  it("never signs in a Google user without a verified email, and a profile is made only by complete_google_profile", () => {
    expect(src).toContain("email_verified");
    expect(readFileSync("src/app/actions/google.ts", "utf8")).toContain("complete_google_profile");
  });
});
