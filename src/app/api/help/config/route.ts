import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { enforceClientLimit } from "@/lib/rate-limit";
import { cleanBrand } from "@/lib/brand-text";


export const runtime = "nodejs";

/** Public, read-only: the support agent name and welcome line the admin set (empty = built-in defaults). */
export async function GET() {
  // read-only, cached 30s at the edge; this limit only guards the origin from a single client hammering it
  if (!(await enforceClientLimit("help-config", 60, 60 * 1000)).ok) return NextResponse.json({ name: "", welcome: "" }, { status: 429, headers: { "Retry-After": "30" } });
  let name = "";
  let welcome = "";
  try {
    const { data } = await (await supabaseServer()).from("platform_settings_public").select("value").eq("key", "platform").maybeSingle();
    const v = (data?.value ?? {}) as { supportAgentName?: unknown; supportWelcome?: unknown };
    if (typeof v.supportAgentName === "string") name = cleanBrand(v.supportAgentName, 30, true);
    if (typeof v.supportWelcome === "string") welcome = cleanBrand(v.supportWelcome, 300, false);
  } catch {
    /* defaults */
  }
  return NextResponse.json({ name, welcome }, { headers: { "Cache-Control": "public, max-age=30, s-maxage=30" } });
}
