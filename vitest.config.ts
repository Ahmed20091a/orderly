import { defineConfig } from "vitest/config";
import path from "node:path";

// Test-only seed passwords for the in-browser demo store. They are never set for a build or a deploy.
process.env.NEXT_PUBLIC_DEMO_SEED_PW ??= "demo1234";
process.env.NEXT_PUBLIC_DEMO_SEED_ADMIN_PW ??= "admin1234";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { environment: "node", include: ["src/tests/**/*.test.ts"] },
});
