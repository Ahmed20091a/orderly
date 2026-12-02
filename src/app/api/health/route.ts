import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Plain liveness answer for free uptime monitors. Shows nothing about the system and touches no data. */
export async function GET() {
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
