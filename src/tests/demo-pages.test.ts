import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import {
  DEMO_ORDERS,
  DEMO_PRODUCTS,
  DEMO_STORE,
  DEMO_TRACK_ID,
  demoOrder,
  demoStats,
  orderTotal,
  toPublicDemoOrder,
} from "@/lib/demo/sample";
import { PUBLIC_ITEM_KEYS, PUBLIC_ORDER_KEYS } from "@/lib/public-order";
import type { OrderStatus } from "@/lib/types";

/** Every file the public demo is made of. */
function demoFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...demoFiles(full));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

const DEMO_SOURCES = [
  ...demoFiles("src/app/demo"),
  ...demoFiles("src/components/demo"),
  "src/lib/demo/sample.ts",
];

describe("public demo (/demo)", () => {
  it("ships five orders, one in each status a seller works through, and totals that add up", () => {
    expect(DEMO_ORDERS).toHaveLength(5);
    const statuses = new Set<OrderStatus>(DEMO_ORDERS.map((order) => order.status));
    for (const status of ["new", "confirmed", "preparing", "shipped", "delivered"] as OrderStatus[]) {
      expect(statuses.has(status), `missing a ${status} order`).toBe(true);
    }
    for (const order of DEMO_ORDERS) {
      expect(order.total).toBe(orderTotal(order.items, order.shippingFee ?? 0));
      expect(order.items.length).toBeGreaterThan(0);
      expect(order.customerPhone.startsWith("0100000")).toBe(true); // obviously fake number
    }
    expect(new Set(DEMO_ORDERS.map((order) => order.publicId)).size).toBe(5);
    expect(demoStats(DEMO_ORDERS).sales).toBe(DEMO_ORDERS.reduce((sum, order) => sum + order.total, 0));
  });

  it("keeps the public tracking contract: no phone, address, notes or item prices", () => {
    const order = demoOrder(DEMO_TRACK_ID);
    expect(order).toBeDefined();
    const publicOrder = toPublicDemoOrder(order!);
    expect(publicOrder).not.toBeNull();
    const record = publicOrder as unknown as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      expect(PUBLIC_ORDER_KEYS).toContain(key);
    }
    expect(record.customerPhone).toBeUndefined();
    expect(record.customerAddress).toBeUndefined();
    expect(record.notes).toBeUndefined();
    for (const item of publicOrder!.items) {
      for (const key of Object.keys(item)) expect(PUBLIC_ITEM_KEYS).toContain(key);
      expect((item as Record<string, unknown>).price).toBeUndefined();
    }
    expect(publicOrder!.storeName).toBe(DEMO_STORE.name);
    expect(publicOrder!.storePhone).toBeNull();
    expect(demoOrder("999999")).toBeUndefined();
  });

  it("renders the sample catalogue with prices, and the demo id is one of the five orders", () => {
    expect(DEMO_PRODUCTS.length).toBeGreaterThanOrEqual(4);
    for (const product of DEMO_PRODUCTS) expect(product.price).toBeGreaterThan(0);
    expect(demoOrder(DEMO_TRACK_ID)).toBeDefined();
  });

  it("never imports Supabase, the API layer or a server action", () => {
    for (const file of DEMO_SOURCES) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toContain("@/lib/supabase");
      expect(source, file).not.toContain("@supabase/");
      expect(source, file).not.toContain("@/lib/api");
      expect(source, file).not.toContain("@/app/actions");
      expect(source, file).not.toMatch(/^\s*["']use server["']/m);
      expect(source, file).not.toMatch(/\bfetch\(/);
    }
  });

  it("is noindex everywhere and stays out of robots.txt and the sitemap", () => {
    expect(readFileSync("src/app/demo/layout.tsx", "utf8")).toContain("index: false");
    for (const page of ["src/app/demo/page.tsx", "src/app/demo/dashboard/page.tsx", "src/app/demo/track/[id]/page.tsx"]) {
      expect(readFileSync(page, "utf8"), page).toContain("index: false");
    }
    expect(readFileSync("src/app/robots.ts", "utf8")).toContain('"/demo"');
    expect(readFileSync("src/app/sitemap.ts", "utf8")).not.toContain("/demo");
  });

  it("shares one tracking component with the live /track page so the two cannot drift", () => {
    expect(readFileSync("src/app/track/[publicId]/page.tsx", "utf8")).toContain("@/components/track/order-view");
    expect(readFileSync("src/components/demo/demo-track.tsx", "utf8")).toContain("@/components/track/order-view");
  });

  it("keeps the entry points: homepage card, footer link and register CTAs", () => {
    expect(readFileSync("src/app/page.tsx", "utf8")).toContain('href="/demo"');
    expect(readFileSync("src/components/site/footer.tsx", "utf8")).toContain('href="/demo"');
    for (const file of ["src/components/demo/demo-bar.tsx", "src/components/demo/demo-store.tsx", "src/components/demo/demo-orders.tsx"]) {
      expect(readFileSync(file, "utf8"), file).toContain("/register?from=demo");
    }
  });

  it("changes only this browser: the demo state lives in sessionStorage, never on a server", () => {
    const source = readFileSync("src/components/demo/use-demo-orders.ts", "utf8");
    expect(source).toContain("sessionStorage");
    expect(source).not.toContain("localStorage");
    expect(source).not.toContain("document.cookie");
  });
});
