import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#ecfdf7",
          100: "#d1fae9",
          200: "#a7f3d6",
          300: "#6ee7bd",
          400: "#34d3a0",
          500: "#12b886",
          600: "#0d9668",
          700: "#0c7856",
          800: "#0d5f47",
          900: "#0c4e3c",
        },
        ink: { DEFAULT: "#0f1c24", soft: "#33474f", mute: "#6b7c84" },
        sand: { 50: "#fbf9f5", 100: "#f5f1e9", 200: "#e9e2d5" },
      },
      fontFamily: { sans: ["var(--font-cairo)", "system-ui", "sans-serif"] },
      boxShadow: {
        soft: "0 1px 2px rgba(15,28,36,.04), 0 12px 32px -12px rgba(15,28,36,.16)",
        lift: "0 2px 4px rgba(15,28,36,.05), 0 24px 48px -16px rgba(15,28,36,.22)",
      },
      keyframes: {
        "fade-up": { "0%": { opacity: "0", transform: "translateY(12px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
        "fade-in": { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        "scale-in": { "0%": { opacity: "0", transform: "scale(.97)" }, "100%": { opacity: "1", transform: "scale(1)" } },
        float: { "0%,100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-8px)" } },
        marquee: { "0%": { transform: "translateX(0)" }, "100%": { transform: "translateX(-50%)" } },
        pop: { "0%": { opacity: "0", transform: "scale(.85)" }, "100%": { opacity: "1", transform: "scale(1)" } },
        "pulse-dot": { "0%,100%": { opacity: "1" }, "50%": { opacity: ".35" } },
        shimmer: { "100%": { transform: "translateX(-100%)" } },
      },
      animation: {
        "fade-up": "fade-up .5s cubic-bezier(.2,.7,.2,1) both",
        "fade-in": "fade-in .4s ease both",
        "scale-in": "scale-in .25s cubic-bezier(.2,.7,.2,1) both",
        shimmer: "shimmer 1.6s infinite",
        "float-slow": "float 7s ease-in-out infinite",
        "float-slower": "float 9s ease-in-out 1s infinite",
        marquee: "marquee 32s linear infinite",
        pop: "pop .35s cubic-bezier(.2,.7,.2,1) both",
        "pulse-dot": "pulse-dot 1.8s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
export default config;
