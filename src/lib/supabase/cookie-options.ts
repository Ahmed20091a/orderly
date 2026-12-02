/** Session cookie flags. HttpOnly: page scripts can never read the session token. Secure in production, SameSite=Lax. */
export const SESSION_COOKIE_OPTIONS = {
  path: "/",
  sameSite: "lax" as const,
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
};
