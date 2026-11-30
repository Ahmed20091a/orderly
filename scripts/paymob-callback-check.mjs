// Sends signed Paymob-style transaction callbacks to a deployed Orderly and prints what the server answers.
// Needs: BASE (site), SELLER (seller uuid), HMAC_FILE (file whose text holds the sandbox HMAC secret on its own line "HMAC secret : <value>"),
// REF (public order id, first 32 chars are used), CENTS (order total in cents), INTEGRATION (integration id).
// These callbacks are signed by this script, not sent by Paymob. They prove Orderly's verification, amount and duplicate handling. They do not prove Paymob delivers callbacks.
import { createHmac } from "node:crypto";
import fs from "node:fs";
const env = (k) => process.env[k] ?? (console.error("missing " + k), process.exit(2));
const [BASE, SELLER, REF, CENTS, INTEGRATION] = ["BASE", "SELLER", "REF", "CENTS", "INTEGRATION"].map(env);
const secret = fs.readFileSync(env("HMAC_FILE"), "utf8").match(/HMAC secret\s*:\s*(\S+)/)[1];
const ORDER = ["amount_cents","created_at","currency","error_occured","has_parent_transaction","id","integration_id","is_3d_secure","is_auth","is_capture","is_refunded","is_standalone_payment","is_voided","order.id","owner","pending","source_data.pan","source_data.sub_type","source_data.type","success"];
const pick = (o, p) => { let c = o; for (const k of p.split(".")) { if (!c || typeof c !== "object") return ""; c = c[k]; } return c == null ? "" : String(c); };
const sign = (obj) => createHmac("sha512", secret).update(ORDER.map((k) => pick(obj, k)).join("")).digest("hex");
const tx = (id, cents, over = {}) => ({ id, amount_cents: Number(cents), created_at: "2026-11-30T12:00:00.000000", currency: "EGP", error_occured: false, has_parent_transaction: false, integration_id: Number(INTEGRATION), is_3d_secure: true, is_auth: false, is_capture: false, is_refunded: false, is_standalone_payment: true, is_voided: false, order: { id: 9000000 + (id % 1000), merchant_order_id: REF.slice(0, 32) }, owner: 1, pending: false, source_data: { pan: "2346", sub_type: "MasterCard", type: "card" }, success: true, ...over });
async function send(name, obj, hmac = sign(obj)) {
  const r = await fetch(`${BASE}/api/webhooks/paymob/${SELLER}?hmac=${hmac}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "TRANSACTION", obj }) });
  console.log(name.padEnd(46), r.status, (await r.text()).slice(0, 120));
}
const base = Date.now() % 1000000000;
await send("wrong HMAC", tx(base, CENTS), "0".repeat(128));
await send("valid HMAC, wrong amount (cents-1)", tx(base + 1, Number(CENTS) - 1));
await send("valid HMAC, failed payment (success=false)", tx(base + 2, CENTS, { success: false }));
await send("valid HMAC, right amount, success", tx(base + 3, CENTS));
await send("same transaction replayed", tx(base + 3, CENTS));
await send("second successful txn for an already paid order", tx(base + 4, CENTS));
await send("integration id not configured", tx(base + 5, CENTS, { integration_id: 1 }));
