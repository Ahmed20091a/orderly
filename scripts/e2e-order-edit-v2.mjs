#!/usr/bin/env node
/**
 * Orderly - isolated Demo Mode E2E test for editing an order (corrected v2).
 * Fixes vs the original: the order link filter no longer matches /dashboard/orders/new; item field ids are
 * (item ids on the edit page are item-name-N, item-qty-N, item-price-N, verified in the source); total is asserted (3 x 12.5 = 37.5); quantity and price
 * validation cases added; serverOutput lives at module scope; Chrome path and demo flag are explicit.
 *
 * Install location: scripts/e2e-order-edit.mjs
 * Run after a successful production build:
 *   node scripts/e2e-order-edit.mjs
 *
 * Requirements:
 *   - Playwright installed in the project
 *   - Chromium available to Playwright
 *   - `npm run build` completed successfully
 *
 * This is a Demo Mode UI regression test only. It does NOT test real
 * Supabase authentication, RLS, database persistence, or production security.
 */

import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const PORT = Number(process.env.ORDERLY_E2E_PORT || 3113);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const REPORT_PATH = "reports/e2e-order-edit-v2.json";
const DEMO_EMAIL = "demo@orderly.app";
const DEMO_PASSWORD = "demo1234";

const results = [];
const errors = [];
let server;
let browser;
let serverOutput = "";

function record(name, passed, details = "") {
  results.push({ name, status: passed ? "PASS" : "FAIL", details });
  console.log(`${passed ? "PASS" : "FAIL"} - ${name}${details ? `: ${details}` : ""}`);
  if (!passed) errors.push(name);
}

async function waitForServer(url, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status < 500) return;
    } catch {
      // Server is still starting.
    }
    await delay(1000);
  }
  throw new Error(`Next.js server did not become ready at ${url}`);
}

async function main() {
  await mkdir("reports", { recursive: true });

  // Use a dedicated port so this script does not collide with a local dev server.
  server = spawn(
    process.platform === "win32" ? "npx.cmd" : "npx",
    ["next", "start", "-p", String(PORT)],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NEXT_PUBLIC_DEMO_MODE: "true",
        NEXT_PUBLIC_SUPABASE_URL: "",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
      },
    },
  );

  server.stdout.on("data", (chunk) => { serverOutput += chunk.toString(); });
  server.stderr.on("data", (chunk) => { serverOutput += chunk.toString(); });

  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    const context = await browser.newContext();
    const page = await context.newPage();

    const consoleErrors = [];
    page.on("pageerror", (error) => consoleErrors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });

    // Demo credentials are test-only credentials documented by the project.
    await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });

    const emailInput = page.locator('input[type="email"]').first();
    const passwordInput = page.locator('input[type="password"]').first();
    await emailInput.fill(DEMO_EMAIL);
    await passwordInput.fill(DEMO_PASSWORD);

    const loginButton = page.getByRole("button", { name: /دخول|تسجيل الدخول|login|sign in/i }).first();
    await loginButton.click();
    await page.waitForURL(/dashboard/, { timeout: 20_000 });
    record("Demo login", true);

    await page.goto(`${BASE_URL}/dashboard/orders`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1000);

    const orderLinks = page.locator('a[href^="/dashboard/orders/"]');
    const candidateHrefs = await orderLinks.evaluateAll((links) =>
      links.map((link) => link.getAttribute("href"))
        .filter((href) => href && /^\/dashboard\/orders\/(?!new$)[^/]+$/.test(href)),
    );
    const uniqueHrefs = [...new Set(candidateHrefs)];

    if (uniqueHrefs.length < 2) {
      throw new Error(`Expected at least two order detail links; found ${uniqueHrefs.length}`);
    }

    const targetHref = uniqueHrefs[0];
    const controlHref = uniqueHrefs[1];

    await page.goto(`${BASE_URL}${targetHref}/edit`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#customerName", { timeout: 10_000 }).catch(() => {});

    const customerName = page.locator("#customerName");
    const customerPhone = page.locator("#customerPhone");
    const customerAddress = page.locator("#customerAddress");
    const itemName = page.locator("#item-name-0");
    const itemQty = page.locator("#item-qty-0");
    const itemPrice = page.locator("#item-price-0");

    for (const [selector, label] of [
      ["#customerName", "customer name"],
      ["#customerPhone", "customer phone"],
      ["#customerAddress", "customer address"],
      ["#item-name-0", "first item name"],
      ["#item-qty-0", "first item quantity"],
      ["#item-price-0", "first item price"],
    ]) {
      if (await page.locator(selector).count() === 0) {
        throw new Error(`Edit form is missing ${label} field (${selector})`);
      }
    }

    const initialName = await customerName.inputValue();
    if (!initialName.trim()) throw new Error("Edit form did not load an existing customer name");
    record("Edit form loads existing order data", true);

    // Empty-name validation: the form should refuse to navigate away.
    await customerName.fill("   ");
    await page.getByRole("button", { name: "حفظ التعديلات" }).click();
    await page.waitForTimeout(400);
    record(
      "Rejects an empty customer name",
      /\/edit\/?$/.test(new URL(page.url()).pathname),
      `Current path: ${new URL(page.url()).pathname}`,
    );

    const stayed = () => /\/edit\/?$/.test(new URL(page.url()).pathname);
    const save = async () => { await page.getByRole("button", { name: "حفظ التعديلات" }).click(); await page.waitForTimeout(400); };
    const bodyText = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");
    await customerName.fill("عميل اختبار Round 4");
    await itemName.fill("صنف اختبار Round 4");
    await itemQty.fill("0"); await itemPrice.fill("12.5"); await save();
    record("Rejects quantity 0 and stays on the form", stayed() && /الكمية/.test(await bodyText()));
    await itemQty.fill("-2"); await save();
    record("Rejects negative quantity", stayed());
    await itemQty.fill("2.5"); await save();
    record("Rejects fractional quantity", stayed());
    await itemQty.fill("3"); await itemPrice.fill("-5"); await save();
    record("Rejects negative price", stayed() && /السعر/.test(await bodyText()));
    await itemPrice.fill("1.234"); await save();
    record("Rejects a price with more than two decimals", stayed());
    await itemPrice.fill("99999999999"); await save();
    record("Rejects an absurdly large price", stayed());
    await customerPhone.fill("abc"); await itemPrice.fill("12.5"); await save();
    record("Rejects a non-numeric phone", stayed());
    await itemName.fill("   "); await customerPhone.fill("01012345678"); await save();
    record("Rejects an empty item name", stayed());
    await itemName.fill("صنف اختبار Round 4");
    await customerPhone.fill("01012345678");
    await customerAddress.fill("عنوان اختبار معزول");
    await itemName.fill("صنف اختبار Round 4");
    await itemQty.fill("3");
    await itemPrice.fill("12.5");

    // other items keep their values, so the expected total is 3 x 12.5 plus whatever the remaining rows add
    let othersTotal = 0;
    for (let i = 1; await page.locator(`#item-qty-${i}`).count() > 0; i++) {
      othersTotal += Number(await page.locator(`#item-qty-${i}`).inputValue()) * Number(await page.locator(`#item-price-${i}`).inputValue());
    }
    const expectedTotal = 37.5 + othersTotal;
    const editedFormTextBeforeSave = (await page.locator("form").innerText()).replace(/\s+/g, " ");
    record(
      `Total in the form updates to ${expectedTotal} (3 x 12.5 + other rows)`,
      editedFormTextBeforeSave.includes(`الإجمالي: ${expectedTotal}`) || editedFormTextBeforeSave.includes(`الإجمالي: ${expectedTotal.toLocaleString("en")}`),
      editedFormTextBeforeSave.match(/الإجمالي[^\n]{0,24}/)?.[0] ?? "no total text",
    );

    await page.getByRole("button", { name: "حفظ التعديلات" }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/edit"), { timeout: 20_000 });
    await page.waitForTimeout(500);

    const detailText = await page.locator("body").innerText();
    record(`Order details show the new total ${expectedTotal}`, detailText.includes(String(expectedTotal)));
    record(
      "Saved customer and item appear on order details",
      detailText.includes("عميل اختبار Round 4") && detailText.includes("صنف اختبار Round 4"),
    );

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1200);
    const reloadedText = await page.locator("body").innerText();
    record(
      "Edited values remain after page reload",
      reloadedText.includes("عميل اختبار Round 4") && reloadedText.includes("صنف اختبار Round 4"),
    );

    await page.goto(`${BASE_URL}/dashboard/orders`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    record("Orders list shows the edited order and keeps the other orders", (await page.locator("body").innerText()).includes("عميل اختبار Round 4") && (await page.locator('a[href^="/dashboard/orders/"]').count()) >= 4);
    // A second order is used as a control to detect accidental cross-order edits.
    await page.goto(`${BASE_URL}${controlHref}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    const controlText = await page.locator("body").innerText();
    record(
      "A different order was not changed",
      !controlText.includes("عميل اختبار Round 4") && !controlText.includes("صنف اختبار Round 4"),
    );

    const realErrors = consoleErrors.filter((e) => !/Failed to load resource.*404/.test(e));
    record("Browser console/page errors (404 resource noise ignored)", realErrors.length === 0, realErrors.join(" | "));
    await context.close();
  } finally {
    if (browser) await browser.close();
    if (server && !server.killed) {
      server.kill("SIGTERM");
      await delay(500);
      if (!server.killed) server.kill("SIGKILL");
    }
  }

  const report = {
    test: "Orderly Demo Mode order-edit E2E",
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    scope: "Demo Mode UI regression only; not a Supabase Auth/RLS/security test.",
    results,
    summary: {
      passed: results.filter((item) => item.status === "PASS").length,
      failed: results.filter((item) => item.status === "FAIL").length,
    },
  };

  await writeFile(REPORT_PATH, JSON.stringify(report, null, 2), "utf8");
  console.log(`\nReport written to ${REPORT_PATH}`);
  if (errors.length) process.exitCode = 1;
}

main().catch(async (error) => {
  const report = {
    test: "Orderly Demo Mode order-edit E2E",
    generatedAt: new Date().toISOString(),
    status: "ERROR",
    error: error?.stack || String(error),
    results,
    serverOutput: serverOutputTail(),
  };
  await mkdir("reports", { recursive: true });
  await writeFile(REPORT_PATH, JSON.stringify(report, null, 2), "utf8");
  console.error(error);
  process.exitCode = 1;
});

function serverOutputTail() {
  return typeof serverOutput === "string" ? serverOutput.slice(-8000) : "";
}
