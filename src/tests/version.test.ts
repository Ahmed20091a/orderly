import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { APP_VERSION } from "@/lib/version";

const read = (f: string) => readFileSync(f, "utf8");

describe("displayed version", () => {
  it("follows v<major>.<minor>.<two-digit patch>", () => {
    expect(APP_VERSION).toMatch(/^v\d+\.\d+\.\d{2}$/);
  });

  it("is driven from the single constant in every footer it appears in", () => {
    for (const f of ["src/components/site/footer.tsx", "src/components/dashboard/shell.tsx", "src/components/admin/shell.tsx"]) {
      const src = read(f);
      expect(src, f).toContain("APP_VERSION");
      expect(src, f).not.toMatch(/v\d+\.\d+\.\d{2}/); // no hardcoded version literals outside the constant
    }
  });

  it("the product delete goes through a confirmation dialog", () => {
    const store = read("src/app/dashboard/products/page.tsx");
    expect(store).toContain("setConfirmProduct(product)");
    expect(read("src/app/dashboard/store/page.tsx")).toContain("dashboard/products");
    expect(store).toContain("حذف نهائي");
    expect(store).not.toContain("onClick={() => remove(product.id)}");
  });
});
