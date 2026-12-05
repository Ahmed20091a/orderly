import { afterEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/version/route";

const KEYS = ["NEXT_PUBLIC_BUILD_COMMIT", "NEXT_PUBLIC_BUILD_TIME", "VERCEL_GIT_COMMIT_SHA", "VERCEL_ENV", "VERCEL_URL"];

afterEach(() => {
  for (const k of KEYS) delete process.env[k];
});

describe("the version route says which build is answering", () => {
  it("reports the commit baked into the build", async () => {
    process.env.NEXT_PUBLIC_BUILD_COMMIT = "32fb6c9ee8e4006a12a1e5c9597e6f86f41caca5";
    process.env.NEXT_PUBLIC_BUILD_TIME = "2026-12-04T04:30:00Z";
    process.env.VERCEL_ENV = "production";
    const res = await GET();
    const body = await res.json();
    expect(body.commit).toBe("32fb6c9ee8e4006a12a1e5c9597e6f86f41caca5");
    expect(body.short).toBe("32fb6c9");
    expect(body.source).toBe("build");
    expect(body.builtAt).toBe("2026-12-04T04:30:00Z");
    // F-4: the deploy environment and deployment id are not exposed to anonymous callers.
    expect(body.environment).toBeUndefined();
    expect(body.deployment).toBeUndefined();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("falls back to Vercel's own Git SHA on a Git-sourced deploy", async () => {
    process.env.VERCEL_GIT_COMMIT_SHA = "abcdef0123456789abcdef0123456789abcdef01";
    const body = await (await GET()).json();
    expect(body.commit).toBe("abcdef0123456789abcdef0123456789abcdef01");
    expect(body.short).toBe("abcdef0");
    expect(body.source).toBe("vercel-git");
  });

  it("prefers the baked commit over the Git SHA", async () => {
    process.env.NEXT_PUBLIC_BUILD_COMMIT = "1111111111111111111111111111111111111111";
    process.env.VERCEL_GIT_COMMIT_SHA = "2222222222222222222222222222222222222222";
    const body = await (await GET()).json();
    expect(body.commit).toBe("1111111111111111111111111111111111111111");
    expect(body.source).toBe("build");
  });

  it("says unknown rather than guessing when nothing is set", async () => {
    const body = await (await GET()).json();
    expect(body.commit).toBe("unknown");
    expect(body.short).toBe("unknown");
    expect(body.source).toBe("unknown");
    expect(body.builtAt).toBe(null);
  });
});
