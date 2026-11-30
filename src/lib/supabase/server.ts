import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/config";

export async function supabaseServer() {
  const cookieStore = await cookies();
  return createServerClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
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
export const SERVICE_RPC_NAMES = ["consume_rate_limit", "get_public_order", "claim_first_admin", "get_public_store", "submit_store_order", "get_quote_data", "capture_lead", "prepare_gateway_checkout", "get_gateway_for_webhook", "record_gateway_payment", "daily_digest", "list_open_stores", "unconfirmed_user_by_email", "issue_signup_code", "check_signup_code", "prepare_signup_email", "list_open_products", "anonymize_customer", "account_exists_by_email", "confirmed_user_by_email", "issue_reset_code", "check_reset_code", "revoke_user_sessions", "google_account_state", "complete_google_profile", "purge_platform_requests", "get_platform_connection", "ingest_platform_order", "save_platform_connection", "purge_platform_events", "save_platform_pull", "get_platform_pull", "finish_platform_pull", "list_due_platform_pulls"] as const;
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


/** Auth admin calls (create or confirm an account). Same key, same file as every other service use. */
export async function authAdminFetch(path: string, init: { method: string; body: unknown }): Promise<Response | null> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !SUPABASE_URL) return null;
  return fetch(`${SUPABASE_URL}/auth/v1/admin/${path}`, {
    method: init.method,
    headers: { apikey: key, Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify(init.body),
  });
}
