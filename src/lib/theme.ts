export const THEME_COOKIE = "orderly-theme";
export type Theme = "light" | "dark";
export const parseTheme = (value: string | undefined | null): Theme => (value === "dark" ? "dark" : "light");

export const MOTION_COOKIE = "orderly-motion";
export const parseReduceMotion = (value: string | undefined | null): boolean => value === "reduce";
