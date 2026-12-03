import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";
import { SESSION_COOKIE_OPTIONS } from "./cookie-options";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/config";

export async function supabaseServer() {
  const cookieStore = await cookies();
  return createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a server component: middleware refreshes the session instead.
        }
      },
    },
  });
}

/**
 * Service role access, deliberately narrow.
 *
 * The service role bypasses RLS, so application code never gets a general client
 * for it. It can only call the RPCs listed here, each of which validates its own
 * input inside the database:
 *   consume_rate_limit  the shared rate limiter
 *   get_public_order    public tracking, returns an explicit field allowlist
 *   claim_first_admin   atomic first-admin bootstrap
 *   get_public_store    public store page, explicit field allowlist
 *   submit_store_order  storefront order; prices and names come from the database
 * Anything else the app needs runs as the signed-in user (RLS) or through an
 * admin RPC that re-checks admin + AAL2 inside the database.
 */
export const SERVICE_RPC_NAMES = ["consume_rate_limit", "get_public_order", "claim_first_admin", "get_public_store", "submit_store_order", "get_quote_data", "capture_lead", "prepare_gateway_checkout", "get_gateway_for_webhook", "record_gateway_payment", "record_gateway_intention", "daily_digest", "list_open_stores", "unconfirmed_user_by_email", "issue_signup_code", "check_signup_code", "prepare_signup_email", "list_open_products", "anonymize_customer", "account_exists_by_email", "confirmed_user_by_email", "issue_reset_code", "check_reset_code", "revoke_user_sessions", "google_account_state", "complete_google_profile", "purge_platform_requests", "get_platform_connection", "ingest_platform_order", "save_platform_connection", "purge_platform_events", "save_platform_pull", "get_platform_pull", "finish_platform_pull", "advance_platform_pull_cursor", "list_due_platform_pulls", "set_google_rotation", "google_rotation_pending", "list_pending_google_rotations", "help_open_ticket", "help_ticket_thread", "help_add_message", "help_close_ticket", "submit_feedback_v2", "rate_feedback", "store_reviews", "google_new_nonce", "google_use_nonce", "claim_google_rotation", "finish_google_rotation", "list_push_subscriptions", "drop_push_subscription", "audit_google_rotation_failed", "record_payment_exception_attempt", "list_pending_payment_exceptions", "claim_failed_payment_exceptions", "mark_payment_exception_alert", "admin_totp_enrolled", "help_visitor_delete", "help_sweep", "record_csp_report", "audit_auth_signin", "gateway_sealed_for", "set_gateway_enabled_verified"] as const;
type ServiceFn = (typeof SERVICE_RPC_NAMES)[number];
type Fns = Database["public"]["Functions"];

export type ServiceRpc = <N extends ServiceFn>(
  name: N,
  args: Fns[N]["Args"],
) => Promise<{ data: Fns[N]["Returns"] | null; error: { message: string } | null }>;

let cached: { key: string; client: SupabaseClient<Database> } | null = null;

export const serviceRpc: ServiceRpc = async (name, args) => {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !SUPABASE_URL || !(SERVICE_RPC_NAMES as readonly string[]).includes(name)) {
    return { data: null, error: { message: "service_unavailable" } };
  }
  if (!cached || cached.key !== key) {
    cached = {
      key,
      client: createClient<Database>(SUPABASE_URL, key, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result = await (cached.client.rpc as any)(name, args);
  return { data: result.data ?? null, error: result.error ? { message: result.error.message } : null };
};


/** Auth admin calls. Private on purpose: only the three operations below can reach the Admin API, each with a fixed path. */
async function authAdminFetch(path: string, init: { method: "POST" | "PUT" | "DELETE"; body: unknown }): Promise<Response | null> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !SUPABASE_URL) return null;
  return fetch(`${SUPABASE_URL}/auth/v1/admin/${path}`, {
    method: init.method,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(init.body),
  });
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const createAuthUser = (body: { email: string; password: string; email_confirm: boolean; user_metadata: Record<string, string> }) => authAdminFetch("users", { method: "POST", body });
export const updateAuthUser = (id: string, body: { password?: string; email_confirm?: boolean }) => (UUID.test(id) ? authAdminFetch(`users/${id}`, { method: "PUT", body }) : Promise.resolve(null));
export async function deleteAuthUser(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const res = await authAdminFetch(`users/${id}`, { method: "DELETE", body: {} });
  return Boolean(res?.ok);
}
