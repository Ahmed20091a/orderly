import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import "./globals.css";
import { ApiProvider } from "@/lib/api";
import { ToastProvider } from "@/components/ui/toast";
import { cookies } from "next/headers";
import { MOTION_COOKIE, THEME_COOKIE, parseReduceMotion, parseTheme } from "@/lib/theme";
import { SupportWhatsapp } from "@/components/site/support-whatsapp";

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  variable: "--font-cairo",
  display: "swap",
});

// Every page renders per request so the CSP nonce from middleware can be
// stamped on the scripts. Without this, prerendered HTML would ship without a
// nonce and a strict CSP would block it.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Orderly",
  description:
    "Orderly منصة عربية لتسجيل طلبات البائعين على السوشيال ميديا، متابعة حالتها، ورابط تتبع للعميل بدون حساب. ابدأ مجانًا.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://orderly.app"),
  openGraph: {
    title: "Orderly",
    description: "سجّل طلباتك، حدّث حالتها، وابعت للعميل رابط يتابع منه طلبه.",
    type: "website",
    locale: "ar_EG",
  },
};

export const viewport: Viewport = {
  themeColor: "#0d9668",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value);
  const reduceMotion = parseReduceMotion(jar.get(MOTION_COOKIE)?.value);
  return (
    <html lang="ar" dir="rtl" className={`${cairo.variable}${theme === "dark" ? " dark" : ""}${reduceMotion ? " reduce-motion" : ""}`} suppressHydrationWarning>
      <body className="font-sans">
        <ApiProvider>
          <ToastProvider>{children}</ToastProvider>
          <SupportWhatsapp />
        </ApiProvider>
      </body>
    </html>
  );
}
