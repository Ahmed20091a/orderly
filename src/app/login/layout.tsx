import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "تسجيل الدخول",
  description: "سجّل دخولك لحساب Orderly وتابع طلبات متجرك.",
  alternates: { canonical: "/login" },
  openGraph: { title: "تسجيل الدخول | Orderly", description: "سجّل دخولك لحساب Orderly وتابع طلبات متجرك.", url: "/login", type: "website", locale: "ar_EG", siteName: "Orderly", images: ["/og.png"] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
