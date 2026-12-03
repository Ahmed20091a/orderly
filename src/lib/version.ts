/**
 * The single source of truth for the displayed product version.
 * Scheme: v<review round>.<feature release within the round>.<fix patch, two digits>
 * Bump this one constant each release; the footers pick it up from here.
 */
export const APP_VERSION = "v10.1.54";
