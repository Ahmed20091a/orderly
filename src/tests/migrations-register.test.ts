import { readdirSync, readFileSync } from "fs";
import { describe, expect, it } from "vitest";

describe("migration history register (0130)", () => {
  const files = readdirSync("supabase/migrations").filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();

  it("0130 backfills a row for every migration up to itself", () => {
    const m = readFileSync("supabase/migrations/0130_schema_migrations.sql", "utf8");
    for (const f of files) {
      expect(m, `missing backfill row for ${f}`).toContain(`('${f.slice(0, 4)}', '${f.slice(5, -4)}')`);
    }
  });

  it("the table is locked down: RLS on, no public/anon/authenticated grants", () => {
    const m = readFileSync("supabase/migrations/0130_schema_migrations.sql", "utf8");
    expect(m).toContain("enable row level security");
    expect(m).toContain("revoke all on public.schema_migrations from public, anon, authenticated");
    expect(m).not.toMatch(/grant .* on public\.schema_migrations/i);
  });

  it("every migration after 0130 appends its own row", () => {
    for (const f of files) {
      const n = parseInt(f.slice(0, 4), 10);
      if (n <= 130) continue;
      const body = readFileSync(`supabase/migrations/${f}`, "utf8");
      expect(body, `${f} must record itself`).toMatch(
        new RegExp(`insert into public\\.schema_migrations[\\s\\S]*'${f.slice(0, 4)}'`),
      );
    }
  });
});
