import type { MetadataRoute } from "next";

// The installed app shows exactly this name under its icon.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Orderly",
    short_name: "Orderly",
    start_url: "/",
    display: "standalone",
    background_color: "#0a1215",
    theme_color: "#0a1215",
    lang: "ar",
    dir: "rtl",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
