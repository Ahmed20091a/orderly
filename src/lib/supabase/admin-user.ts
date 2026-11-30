import { authAdminFetch } from "@/lib/supabase/server";

/** Creates an account that is not confirmed yet. No mail is sent by this call. */
export async function createPendingUser(
  email: string,
  password: string,
  metadata: Record<string, string>,
): Promise<{ ok: true; id: string } | { ok: false; exists: boolean }> {
  try {
    const response = await authAdminFetch("users", {
      method: "POST",
      body: { email, password, email_confirm: false, user_metadata: metadata },
    });
    if (!response) return { ok: false, exists: false };
    if (response.ok) {
      const body = (await response.json()) as { id?: string };
      return body.id ? { ok: true, id: body.id } : { ok: false, exists: false };
    }
    return { ok: false, exists: response.status === 422 || response.status === 409 };
  } catch {
    return { ok: false, exists: false };
  }
}

export async function updateUser(id: string, patch: { password?: string; email_confirm?: boolean }): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return false;
  try {
    const response = await authAdminFetch(`users/${id}`, { method: "PUT", body: patch });
    return Boolean(response?.ok);
  } catch {
    return false;
  }
}
