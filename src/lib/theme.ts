export const THEME_COOKIE = "orderly-theme";
export type Theme = "light" | "dark";
export const parseTheme = (value: string | undefined | null): Theme => (value === "dark" ? "dark" : "light");
