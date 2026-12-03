import { after } from "next/server";

/**
 * Runs best-effort work (owner mail, admin push) after the response is sent, so the visitor never waits for a mail server.
 * after() keeps the serverless function alive until the task ends. Outside a request scope (unit tests, scripts) it runs at once instead.
 * The task must already be safe to lose and must never throw into the caller: errors are swallowed here.
 */
export function background(task: () => Promise<unknown>): void {
  const run = () => Promise.resolve().then(task).catch(() => undefined);
  try {
    after(run);
  } catch {
    void run();
  }
}
