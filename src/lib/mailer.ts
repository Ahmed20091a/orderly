import tls from "node:tls";
import { randomUUID } from "node:crypto";

/** Cairo wall clock with seconds, appended to every subject so Gmail shows each mail as its own conversation. */
function stamp(d = new Date()) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(d);
}

/**
 * Sends one plain text email through the project's SMTP relay (implicit TLS).
 * Settings come from the server environment; nothing here is ever sent to the browser.
 */
export function mailerConfigured(env: NodeJS.ProcessEnv = process.env) {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.MAIL_FROM);
}

const clean = (v: string) => v.replace(/[\r\n]+/g, " ").trim();
const b64 = (v: string) => Buffer.from(v, "utf8").toString("base64");

export function buildMessage(from: string, to: string, subject: string, body: string, html?: string, replyTo?: string) {
  const head = [
    `From: ${clean(from)}`,
    ...(replyTo && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(replyTo) ? [`Reply-To: ${replyTo}`] : []),
    `To: ${clean(to)}`,
    `Subject: =?UTF-8?B?${b64(clean(subject))}?=`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    "Auto-Submitted: auto-generated",
    "X-Auto-Response-Suppress: OOF, AutoReply",
    `Message-ID: <${randomUUID()}@orderly-eg.vercel.app>`,
    `X-Entity-Ref-ID: ${randomUUID()}`,
    "MIME-Version: 1.0",
  ];
  const wrap = (v: string) => (b64(v).match(/.{1,76}/g) ?? []).join("\r\n");
  if (!html) {
    return [...head, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(body)].join("\r\n");
  }
  const boundary = "orderly-alt-7f3a";
  return [
    ...head,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(body),
    `--${boundary}`,
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(html),
    `--${boundary}--`,
  ].join("\r\n");
}

export async function sendMail(to: string, subject: string, body: string, env: NodeJS.ProcessEnv = process.env, html?: string, uncounted = false, kind: "code" | "notice" = "notice"): Promise<boolean> {
  if (!mailerConfigured(env)) return false;
  // Shared daily budget, reserved before sending. The cap-alert mail itself (uncounted) is exempt: 2 a day at most.
  if (!uncounted && env === process.env) {
    const { reserveMail } = await import("@/lib/mail-gate");
    if (!(await reserveMail(kind))) return false;
  }
  const sent = await sendRaw(to, subject, body, env, html);
  // Counted for the Brevo daily-cap alert (src/lib/mail-budget.ts); the alert mail itself is not counted.
  if (sent && !uncounted && env === process.env) {
    const { trackMailSent } = await import("@/lib/mail-budget");
    await trackMailSent(env);
  }
  return sent;
}

function sendRaw(to: string, subject: string, body: string, env: NodeJS.ProcessEnv, html?: string): Promise<boolean> {
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to)) return Promise.resolve(false);
  const host = env.SMTP_HOST as string;
  const port = Number(env.SMTP_PORT ?? 465);
  const fromHeader = env.MAIL_FROM as string;
  const fromAddr = (fromHeader.match(/<([^>]+)>/)?.[1] ?? fromHeader).trim();

  return new Promise<boolean>((resolve) => {
    const socket = tls.connect({ host, port, servername: host });
    socket.setTimeout(15000);
    let buffer = "";
    let step = 0;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    const script: { send: string | null; expect: string }[] = [
      { send: null, expect: "220" },
      { send: "EHLO orderly", expect: "250" },
      { send: "AUTH LOGIN", expect: "334" },
      { send: b64(env.SMTP_USER as string), expect: "334" },
      { send: b64(env.SMTP_PASS as string), expect: "235" },
      { send: `MAIL FROM:<${fromAddr}>`, expect: "250" },
      { send: `RCPT TO:<${to}>`, expect: "250" },
      { send: "DATA", expect: "354" },
      { send: `${buildMessage(fromHeader, to, `${clean(subject)} · ${stamp()}`, body, html, env.MAIL_REPLY_TO).replace(/^\./gm, "..")}\r\n.`, expect: "250" },
      { send: "QUIT", expect: "221" },
    ];
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      // a reply is complete when its last line has a space after the code
      const lines = buffer.split("\r\n");
      if (lines[lines.length - 1] !== "") return;
      const last = lines[lines.length - 2] ?? "";
      if (!/^\d{3} /.test(last)) return;
      buffer = "";
      if (!last.startsWith(script[step].expect)) return finish(false);
      step += 1;
      if (step >= script.length) return finish(true);
      socket.write(`${script[step].send}\r\n`);
    });
    socket.on("timeout", () => finish(false));
    socket.on("error", () => finish(false));
    socket.on("close", () => finish(step >= script.length - 1));
  });
}
