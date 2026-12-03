import { unseal } from "@/lib/gateways/seal";
import { serviceRpc } from "@/lib/supabase/server";
import { fetchShopifyOrders } from "./shopify-pull";

export interface SyncSummary {
  status: "ok" | "auth" | "error" | "limit" | "missing" | "pii" | "plan" | "throttled" | "unavailable" | "network" | "bad_response";
  created: number;
  duplicate: number;
  rejected: number;
}

/** One pull for one store. Orders go through the same ingest function as webhooks, so the dedupe and the daily cap are shared. */
export async function syncShopify(sellerId: string, fetchImpl: typeof fetch = fetch): Promise<SyncSummary> {
  const out: SyncSummary = { status: "missing", created: 0, duplicate: 0, rejected: 0 };
  const job = await serviceRpc("get_platform_pull", { p_seller: sellerId, p_platform: "shopify" });
  const row = job.data as { token: string; host: string; sealed: string; since: string; since_id?: number | string } | null;
  if (!row) return out;
  const secrets = unseal("platform-pull:shopify", row.sealed);
  if (!secrets?.token) {
    await serviceRpc("finish_platform_pull", { p_seller: sellerId, p_platform: "shopify", p_status: "error", p_since: null });
    return { ...out, status: "error" };
  }
  const since = new Date(row.since);
  const sinceId = Number(row.since_id ?? 0);
  const pulled = await fetchShopifyOrders(row.host, secrets.token, since, fetchImpl, Number.isSafeInteger(sinceId) && sinceId > 0 ? sinceId : 0);
  if (!pulled.ok) {
    // keep "pii" as its own stored status: reconnecting can never fix a store that hides customer data, so it must not read as "auth"
    const fin = await serviceRpc("finish_platform_pull", { p_seller: sellerId, p_platform: "shopify", p_status: pulled.reason, p_since: null });
    if (fin.error) return { ...out, status: "error" };
    return { ...out, status: pulled.reason };
  }
  let status: SyncSummary["status"] = "ok";
  for (const order of pulled.orders) {
    const r = await serviceRpc("ingest_platform_order", {
      p_token: row.token,
      p_platform: "shopify",
      p_external_id: order.externalId,
      p_customer: order.customer,
      p_items: order.items,
      p_shipping: order.shipping,
      p_discount: order.discount,
    });
    if (r.error) {
      // the monthly plan limit is its own status: the cursor stays, and the daily pull picks the rest up once the limit renews or the plan is upgraded
      status = /free_plan_limit_reached/.test(String(r.error.message ?? "")) ? "plan" : "error";
      break;
    }
    if (r.data === "created") out.created++;
    else if (r.data === "duplicate") out.duplicate++;
    else if (r.data === "limit") {
      status = "limit";
      break;
    } else out.rejected++;
  }
  out.rejected += pulled.skipped;
  // the cursor only moves when every order was handled, so a stopped run is retried from the same point
  // status, time cursor and id cursor are written by ONE database call (one statement), so they can never disagree after a failure
  const fin = await serviceRpc("finish_platform_pull", { p_seller: sellerId, p_platform: "shopify", p_status: status, p_since: status === "ok" ? pulled.newest : null, p_since_id: status === "ok" && pulled.newestId ? String(pulled.newestId) : null });
  // a failed finish is reported as an error: the run is retried from the last saved point, never silently treated as done
  if (fin.error) return { ...out, status: "error" };
  return { ...out, status };
}
