import type { Metadata } from "next";
import HowItWorksClient from "./how-it-works-client";

const TITLE = "إزاي Orderly بيشتغل";
const TEXT =
  "شرح كامل لنظام Orderly خطوة بخطوة: الحساب، المتجر والمنتجات، الطلبات وحالاتها الثلاثة، رابط التتبع للعميل، الدفع والتوصيل، لوحة التحكم، والخطة المجانية.";

export const metadata: Metadata = {
  title: TITLE,
  description: TEXT,
  alternates: { canonical: "/how-it-works" },
  openGraph: {
    title: `${TITLE} | Orderly`,
    description: TEXT,
    type: "website",
    locale: "ar_EG",
    siteName: "Orderly",
    url: "/how-it-works",
    images: ["/og.png"],
  },
  twitter: { card: "summary_large_image", title: `${TITLE} | Orderly`, description: TEXT, images: ["/og.png"] },
};

export default function HowItWorksPage() {
  return <HowItWorksClient />;
}
