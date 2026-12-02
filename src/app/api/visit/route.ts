import { NextResponse } from "next/server";
import nodemailer from "nodemailer";
import { trackMailSent } from "@/lib/mail-budget";
import { reserveMail } from "@/lib/mail-gate";
import { logServerError } from "@/lib/server-log";
import { enforceClientLimit, enforceRateLimit } from "@/lib/rate-limit";
import { DAILY_CAP, VISITOR_COOKIE, buildVisitorMail, cleanPath, deviceType, isBot, referrerHost, skipPath } from "@/lib/visitor-notify";
import { readBody, sameOrigin } from "../gateways/guard";

export const runtime = "nodejs";

const quiet = (status = 204) => new NextResponse(null, { status, headers: { "Cache-Control": "no-store" } });

// Called once per browser from a small beacon after the page is idle, so it never touches page speed. A cookie marks the
// browser; without it we send one email to the owner. Capped per client and per day. Never fails the visitor.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return quiet(403);
  if (process.env.VISITOR_NOTIFY === "off" || !process.env.SMTP_USER || !process.env.SMTP_PASS) return quiet();
  const cookies = req.headers.get("cookie") ?? "";
  if (cookies.includes(`${VISITOR_COOKIE}=`) || /(?:^|;\s*)sb-/.test(cookies)) return quiet(); // already counted, or a signed-in user
  const ua = req.headers.get("user-agent");
  if (isBot(ua)) return quiet();
  const body = await readBody(req);
  const path = cleanPath(body?.path);
  if (!path || skipPath(path)) return quiet();

  const res = quiet();
  res.cookies.set(VISITOR_COOKIE, crypto.randomUUID().replace(/-/g, "").slice(0, 16), { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });

  try {
    if (!(await enforceClientLimit("visit", 3, 60 * 60 * 1000)).ok) return res;
    if (!(await enforceRateLimit("visit-day", "all", DAILY_CAP, 24 * 60 * 60 * 1000)).ok) return res; // at most DAILY_CAP emails per rolling day
    if (!(await reserveMail("notice"))) return res; // shared daily Brevo budget
    const mail = buildVisitorMail({
      path,
      referrer: referrerHost(body?.referrer, req.headers.get("host")),
      device: deviceType(ua ?? ""),
      country: req.headers.get("x-vercel-ip-country"),
      at: new Date(),
    });
    const transport = nodemailer.createTransport({ host: process.env.SMTP_HOST ?? "smtp-relay.brevo.com", port: 465, secure: true, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }, connectionTimeout: 8000, socketTimeout: 8000 });
    await transport.sendMail({ from: `Orderly <${process.env.SMTP_FROM ?? "ahmedahmed2009ar@gmail.com"}>`, to: process.env.VISITOR_NOTIFY_TO ?? "ahmedahmed2009ar@gmail.com", subject: mail.subject, text: mail.text });
    await trackMailSent(); // this mail uses its own transport, so it is counted here for the Brevo daily-cap alert
  } catch (e) {
    logServerError("visit-notify", e);
  }
  return res;
}
