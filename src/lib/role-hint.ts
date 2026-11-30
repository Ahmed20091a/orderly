/** A display-only hint about who is signed in, so public pages can pick the right button on the server. It grants nothing. */
export const ROLE_COOKIE = "orderly_role";
export type RoleHint = "seller" | "customer" | "admin" | null;

export function parseRoleHint(value: string | undefined): RoleHint {
  return value === "seller" || value === "customer" || value === "admin" ? value : null;
}
