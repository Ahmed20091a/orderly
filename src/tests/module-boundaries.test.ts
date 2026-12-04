import { describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const checker = path.resolve(process.cwd(), "scripts/check-module-boundaries.mjs");

describe("module boundaries", () => {
  it("accepts the current help-widget and demo-store dependency graphs", () => {
    const result = spawnSync(process.execPath, [checker], { cwd: process.cwd(), encoding: "utf8" });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toContain("PASS module boundaries");
    expect(result.stdout).toContain("no cross-boundary dependency");
  });

  it("rejects static and dynamic cross-boundary imports resolved through @ aliases", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "orderly-boundary-negative-"));
    try {
      mkdirSync(path.join(root, "src/components/site"), { recursive: true });
      mkdirSync(path.join(root, "src/lib/demo"), { recursive: true });
      writeFileSync(path.join(root, "tsconfig.json"), JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          baseUrl: ".",
          paths: { "@/*": ["src/*"] },
        },
      }));
      writeFileSync(
        path.join(root, "src/components/site/help-widget.tsx"),
        'import { demo } from "@/lib/demo/store";\nvoid import("@/lib/demo/store");\nexport const value = demo;\n',
      );
      writeFileSync(path.join(root, "src/lib/demo/store.ts"), "export const demo = 1;\n");
      const result = spawnSync(process.execPath, [checker, "--project-root", root], { cwd: process.cwd(), encoding: "utf8" });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("FAIL module boundaries: cross-boundary dependency detected");
      expect(result.stderr).toContain("static import");
      expect(result.stderr).toContain("dynamic import");
      expect(result.stderr).toContain("src/lib/demo/store.ts");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
