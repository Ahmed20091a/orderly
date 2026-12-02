import { assertMode } from "./mode";

/** Run mode comes from mode.ts. Demo needs an explicit NEXT_PUBLIC_DEMO_MODE=true; a production
 *  build with missing Supabase settings fails instead of silently becoming a demo.
 *  Each variable is read by its literal name so Next.js can inline it in the browser bundle. */
const MODE = assertMode({
  NODE_ENV: process.env.NODE_ENV,
  NEXT_PUBLIC_DEMO_MODE: process.env.NEXT_PUBLIC_DEMO_MODE,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
});
export const SUPABASE_URL = MODE === "supabase" ? (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim() : "";
export const SUPABASE_ANON_KEY = MODE === "supabase" ? (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").trim() : "";
export const IS_DEMO = MODE === "demo";

export const DEFAULT_SETTINGS = {
  platformName: "Orderly",
  freePlanMonthlyOrders: 50,
  supportWhatsapp: "",
  maintenanceMode: false,
  supportAgentName: "",
  supportWelcome: "",
};
