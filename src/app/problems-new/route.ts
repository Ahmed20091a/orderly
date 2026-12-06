import { NextResponse } from "next/server";
import { headers } from "next/headers";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { IS_DEMO } from "@/lib/config";
import { getSessionAction, isAdminAction } from "@/app/actions/auth";

/**
 * /problems-new — the new problems board, for the owner only.
 *
 * A route handler rather than a page component on purpose: the board is one
 * self-contained HTML document (fixed 1920x1080 canvas, its own styles and its own
 * renderer) and serving it from disk keeps it byte-identical to the version that was
 * built and checked at that size. A React page would also inherit the site shell
 * (help widget, banners, fonts), which would move the board off its canvas.
 *
 * The gate is the admin panel's own gate, in the same order:
 *   no session or not an admin -> /admin/login
 *   enrolled admin at aal1     -> /admin/mfa?mode=verify
 *   unenrolled admin           -> /admin/mfa?mode=enroll
 * Only an admin whose token reached aal2 gets the document. The file lives in
 * content/, not public/: nothing serves it by path, and this handler is its only reader.
 *
 * The middleware's per-request CSP nonce is stamped on the document's single <style>
 * and single <script>, because production CSP has no 'unsafe-inline'.
 */

export const dynamic = "force-dynamic";

// Read once per server instance. The file is shipped with the function through
// outputFileTracingIncludes in next.config.ts.
const BOARD_PATH = join(process.cwd(), "content", "problems-board.html");
let cached: string | null = null;

function board(): string {
  if (cached === null) cached = readFileSync(BOARD_PATH, "utf8");
  return cached;
}

export async function GET(request: Request) {
  if (!IS_DEMO) {
    const [access, current] = await Promise.all([isAdminAction(), getSessionAction()]);
    if (!access.admin || !current) {
      return NextResponse.redirect(new URL("/admin/login", request.url));
    }
    if (access.mfa === "enroll") {
      return NextResponse.redirect(new URL("/admin/mfa?mode=enroll", request.url));
    }
    if (access.mfa === "required") {
      return NextResponse.redirect(new URL("/admin/mfa?mode=verify", request.url));
    }
  }

  const nonce = (await headers()).get("x-nonce") ?? "";
  // The document declares its nonce slots; filling them here keeps the CSP strict
  // (no 'unsafe-inline'). With no nonce the browser blocks the style and the script,
  // which is the safe way to fail.
  const html = board().split("__CSP_NONCE__").join(nonce);

  return new NextResponse(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      // never cached by a shared cache, never indexed, never archived
      "cache-control": "no-store, private",
      "x-robots-tag": "noindex, nofollow, noarchive",
    },
  });
}
