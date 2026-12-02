"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "./types";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/config";

let client: ReturnType<typeof createBrowserClient<Database>> | null = null;

export function supabaseBrowser() {
  if (!client) {
    client = createBrowserClient<Database>(SUPABASE_URL, SUPABASE_ANON_KEY, {
      // The session cookie must be readable by this client, so it cannot be HttpOnly. It is Secure on HTTPS and SameSite=Lax.
      cookieOptions: { path: "/", sameSite: "lax", secure: typeof location !== "undefined" && location.protocol === "https:" },
    });
  }
  return client;
}
