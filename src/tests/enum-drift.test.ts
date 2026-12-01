import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

// 0063-style drift guard, extended: the zod enums the API accepts must equal the database
// check constraints the rows are written under. A value added on one side only either rejects
// valid writes or accepts rows the database then refuses. Pinned pairs, last migration wins.
const MIGRATIONS = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort()
  .map((f) => readFileSync(`supabase/migrations/${f}`, "utf8")).join("\n");
const VALIDATION = readFileSync("src/lib/validation.ts", "utf8");

function dbEnum(column: string, table?: string): string[] {
  // Common column names (status) exist on many tables; scope to one table when given.
  let text = MIGRATIONS;
  if (table) {
    const chunks: string[] = [];
    for (const m of MIGRATIONS.matchAll(new RegExp(`create table (?:if not exists )?public\\.${table} \\(([\\s\\S]*?)\\n\\);`, "gi"))) chunks.push(m[1]);
    for (const m of MIGRATIONS.matchAll(new RegExp(`alter table public\\.${table}[^;]*;`, "gi"))) chunks.push(m[0]);
    text = chunks.join("\n");
  }
  const re = new RegExp(`check \\(\\s*(?:\\w+\\.)?${column} in \\(([^)]*)\\)\\)`, "gi");
  let list: string[] | null = null;
  for (const m of text.matchAll(re)) {
    list = [...m[1].matchAll(/'([^']+)'/g)].map((v) => v[1]);
  }
  if (!list) throw new Error(`no check constraint found for ${column}`);
  return list.sort();
}

function tsEnum(field: string, occurrence = 0): string[] {
  const re = new RegExp(`${field}: z\\s*\\n?\\s*\\.enum\\(\\[([^\\]]*)\\]\\)|${field}: z\\.enum\\(\\[([^\\]]*)\\]\\)`, "g");
  const matches = [...VALIDATION.matchAll(re)];
  const m = matches[occurrence];
  if (!m) throw new Error(`no zod enum found for ${field} (occurrence ${occurrence})`);
  const body = m[1] ?? m[2];
  return [...body.matchAll(/"([^"]+)"/g)].map((v) => v[1]).sort();
}

describe("enum drift: zod schemas mirror the database check constraints", () => {
  it("orders.channel", () => {
    expect(tsEnum("channel")).toEqual(dbEnum("channel"));
  });
  it("orders.payment_method (orderInputSchema)", () => {
    expect(tsEnum("paymentMethod")).toEqual(dbEnum("payment_method"));
  });
  it("orders.payment_status", () => {
    expect(tsEnum("paymentStatus")).toEqual(dbEnum("payment_status"));
  });
  it("orders.delivery_status", () => {
    expect(tsEnum("deliveryStatus")).toEqual(dbEnum("delivery_status"));
  });
  it("orders.status (orderUpdateSchema)", () => {
    expect(tsEnum("status")).toEqual(dbEnum("status", "orders"));
  });
  it("store currency", () => {
    expect(tsEnum("currency")).toEqual(dbEnum("currency"));
  });
});
