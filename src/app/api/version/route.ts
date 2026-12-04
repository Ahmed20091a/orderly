import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Which build is answering. The commit is baked into the bundle at build time, so the running code itself carries
 * it; Vercel's own Git SHA is used when the deployment is Git-sourced. Nothing secret is exposed.
 */
export function GET() {
  const baked = process.env.NEXT_PUBLIC_BUILD_COMMIT ?? "";
  const gitSha = process.env.VERCEL_GIT_COMMIT_SHA ?? "";
  const commit = baked || gitSha || "unknown";
  return NextResponse.json(
    {
      commit,
      short: commit === "unknown" ? "unknown" : commit.slice(0, 7),
      source: baked ? "build" : gitSha ? "vercel-git" : "unknown",
      builtAt: process.env.NEXT_PUBLIC_BUILD_TIME ?? null,
      environment: process.env.VERCEL_ENV ?? "local",
      deployment: process.env.VERCEL_URL ?? null,
      checkedAt: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } },
  );
}
