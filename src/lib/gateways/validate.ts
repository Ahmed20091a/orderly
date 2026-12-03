import { GATEWAYS, isGatewayId } from "./catalog";
import { unseal } from "./seal";

/** Decrypts a gateway's sealed value AND checks it against that gateway's real credential schema:
 *  a plain object with exactly the secret fields of the catalog, each a string matching its pattern.
 *  Arrays, empty objects, missing, extra or wrong-type fields are rejected. Nothing is logged. */
export function unsealGatewaySecrets(id: string, blob: string, env: NodeJS.ProcessEnv = process.env): Record<string, string> | null {
  if (!isGatewayId(id)) return null;
  const raw = unseal(id, blob, env) as unknown;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const secretFields = GATEWAYS[id].fields.filter((f) => f.secret);
  const keys = Object.keys(raw as Record<string, unknown>);
  if (keys.length !== secretFields.length) return null;
  const out: Record<string, string> = {};
  for (const f of secretFields) {
    const v = (raw as Record<string, unknown>)[f.key];
    if (typeof v !== "string" || !f.pattern.test(v)) return null;
    out[f.key] = v;
  }
  return out;
}
