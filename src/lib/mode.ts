/**
 * Run mode policy (round 4). Pure function so every env combination can be tested.
 *
 *  - Demo is ONLY enabled by an explicit NEXT_PUBLIC_DEMO_MODE=true. Missing
 *    Supabase variables never switch an app into demo mode in production.
 *  - A demo deployment holds no Supabase settings at all (URL, anon key, service
 *    key). Demo and production configuration are kept apart on purpose.
 *  - A production (Supabase) deployment needs a complete, valid pair: an https
 *    URL and an anon key. One without the other is refused in every environment.
 *  - Outside production only, a fully empty environment falls back to demo so a
 *    fresh checkout runs. It is never allowed when NODE_ENV=production.
 */
export type ModeEnv = {
  NODE_ENV?: string;
  NEXT_PUBLIC_DEMO_MODE?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};
export type ModeResult = { ok: true; mode: "demo" | "supabase" } | { ok: false; problem: string };

const filled = (v: string | undefined) => v !== undefined && v.trim() !== "";

export function resolveMode(env: ModeEnv): ModeResult {
  const prod = env.NODE_ENV === "production";
  const flag = env.NEXT_PUBLIC_DEMO_MODE === undefined ? "" : env.NEXT_PUBLIC_DEMO_MODE.trim();
  if (flag !== "" && flag !== "true" && flag !== "false") {
    return { ok: false, problem: 'NEXT_PUBLIC_DEMO_MODE must be exactly "true" or "false" (or unset)' };
  }
  const hasUrl = filled(env.NEXT_PUBLIC_SUPABASE_URL);
  const hasKey = filled(env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  const hasService = filled(env.SUPABASE_SERVICE_ROLE_KEY);

  if (flag === "true") {
    if (hasUrl || hasKey || hasService) {
      return { ok: false, problem: "NEXT_PUBLIC_DEMO_MODE=true must not be combined with Supabase variables. Keep demo and production settings separate" };
    }
    return { ok: true, mode: "demo" };
  }

  if (hasUrl !== hasKey) {
    return { ok: false, problem: "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set together" };
  }
  if (hasUrl && hasKey) {
    let https = false;
    try {
      https = new URL((env.NEXT_PUBLIC_SUPABASE_URL as string).trim()).protocol === "https:";
    } catch {
      https = false;
    }
    if (!https) return { ok: false, problem: "NEXT_PUBLIC_SUPABASE_URL must be a valid https URL" };
    return { ok: true, mode: "supabase" };
  }
  // neither Supabase variable is set and demo was not requested explicitly
  if (prod) {
    return { ok: false, problem: "Supabase settings are missing and NEXT_PUBLIC_DEMO_MODE is not true. Production never falls back to demo automatically" };
  }
  if (hasService) {
    return { ok: false, problem: "SUPABASE_SERVICE_ROLE_KEY is set without the public Supabase variables" };
  }
  return { ok: true, mode: "demo" };
}

export function assertMode(env: ModeEnv): "demo" | "supabase" {
  const r = resolveMode(env);
  if (!r.ok) throw new Error(`Refusing to run: ${r.problem}`);
  return r.mode;
}
