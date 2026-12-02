import { VisitBeacon } from "@/components/site/visit-beacon";
import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import "./globals.css";
import { ApiProvider } from "@/lib/api";
import { ToastProvider } from "@/components/ui/toast";
import { RoleHintProvider } from "@/components/site/role-hint-context";
import { ROLE_COOKIE, parseRoleHint } from "@/lib/role-hint";
import { cookies } from "next/headers";
import { MOTION_COOKIE, THEME_COOKIE, parseReduceMotion, parseTheme } from "@/lib/theme";
import { JsonLd } from "@/components/site/json-ld";
import { HelpWidgetLazy } from "@/components/site/help-widget-lazy";
import { FeedbackWidgetLazy } from "@/components/site/feedback-widget-lazy";
import { MirrorBanner } from "@/components/site/mirror-banner";

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  variable: "--font-cairo",
  display: "swap",
});

// Every page renders per request so the CSP nonce from middleware can be
// stamped on the scripts. Without this, prerendered HTML would ship without a
// nonce and a strict CSP would block it.
export const dynamic = "force-dynamic";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://orderly.app";
const DESCRIPTION =
  "Orderly برنامج لإدارة الطلبات مع صفحة متجر مجانية في مصر: سجّل طلبات واتساب وفيسبوك وإنستجرام، تابع الدفع عند الاستلام والتوصيل، وابعت للعميل رابط تتبع بدون حساب. ابدأ مجانًا.";

export const metadata: Metadata = {
  title: { default: "Orderly", template: "%s | Orderly" },
  description: DESCRIPTION,
  applicationName: "Orderly",
  appleWebApp: { title: "Orderly", capable: true, statusBarStyle: "black-translucent" },
  icons: { icon: "/icon.svg", apple: "/icon-180.png" },
  keywords: [
    "صفحة متجر مجانية",
    "صفحة متجر مجاني",
    "البيع أونلاين في مصر",
    "برنامج إدارة الطلبات",
    "برنامج إدارة طلبات واتساب",
    "تتبع الشحن",
    "الدفع عند الاستلام",
    "تجار فيسبوك وإنستجرام",
    "متجر على السوشيال ميديا",
    "حساب ربح المتجر",
    "online store Egypt",
    "sell online Egypt",
    "order management system",
    "WhatsApp order management",
    "order tracking",
    "cash on delivery Egypt",
  ],
  metadataBase: new URL(SITE),
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
  openGraph: {
    title: "Orderly",
    description: DESCRIPTION,
    type: "website",
    locale: "ar_EG",
    siteName: "Orderly",
    url: "/",
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Orderly" }],
  },
  twitter: { card: "summary_large_image", title: "Orderly", description: DESCRIPTION, images: ["/og.png"] },
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", name: "Orderly", url: SITE, logo: `${SITE}/icon.svg` },
    { "@type": "WebSite", name: "Orderly", url: SITE, inLanguage: "ar" },
    {
      "@type": "SoftwareApplication",
      name: "Orderly",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      inLanguage: "ar",
      description: DESCRIPTION,
      offers: { "@type": "Offer", price: "0", priceCurrency: "EGP" },
    },
  ],
};

// The browser bar follows the theme the person chose (cookie), not a fixed green.
export async function generateViewport(): Promise<Viewport> {
  const chosen = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = chosen ? parseTheme(chosen) : null;
  const themeColor = theme
    ? theme === "dark" ? "#0a1215" : "#fbf9f5"
    : [
        { media: "(prefers-color-scheme: dark)", color: "#0a1215" },
        { media: "(prefers-color-scheme: light)", color: "#fbf9f5" },
      ];
  return { themeColor, width: "device-width", initialScale: 1 };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value);
  const reduceMotion = parseReduceMotion(jar.get(MOTION_COOKIE)?.value);
  const hint = parseRoleHint(jar.get(ROLE_COOKIE)?.value);
  const signedIn = jar.getAll().some((c) => c.name.startsWith("sb-"));
  const role = signedIn ? (hint ?? "seller") : null;
  return (
    <html lang="ar" dir="rtl" className={`${cairo.variable}${theme === "dark" ? " dark" : ""}${reduceMotion ? " reduce-motion" : ""}`} suppressHydrationWarning>
      <body className="font-sans">
        {process.env.NEXT_PUBLIC_MIRROR_BANNER === "1" ? <MirrorBanner /> : null}
        <JsonLd data={structuredData} />
        <ApiProvider>
          <RoleHintProvider role={role}>
            <ToastProvider>{children}</ToastProvider>
          </RoleHintProvider>
          <HelpWidgetLazy />
          <FeedbackWidgetLazy />
          <VisitBeacon />
        </ApiProvider>
      </body>
    </html>
  );
}
