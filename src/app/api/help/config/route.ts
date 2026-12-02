import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";

/** Public, read-only: the support agent name and welcome line the admin set (empty = built-in defaults). */
export async function GET() {
  let name = "";
  let welcome = "";
  try {
    const { data } = await (await supabaseServer()).from("platform_settings_public").select("value").eq("key", "platform").maybeSingle();
    const v = (data?.value ?? {}) as { supportAgentName?: unknown; supportWelcome?: unknown };
    if (typeof v.supportAgentName === "string") name = v.supportAgentName.slice(0, 30);
    if (typeof v.supportWelcome === "string") welcome = v.supportWelcome.slice(0, 300);
  } catch {
    /* defaults */
  }
  return NextResponse.json({ name, welcome }, { headers: { "Cache-Control": "public, max-age=30, s-maxage=30" } });
}
