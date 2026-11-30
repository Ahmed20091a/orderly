import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "إنشاء حساب تاجر",
  description: "افتح متجر أونلاين مجاني على Orderly وابدأ البيع أونلاين في مصر: سجّل طلباتك وتابع الدفع عند الاستلام والتوصيل.",
  alternates: { canonical: "/register" },
  openGraph: { title: "إنشاء حساب تاجر | Orderly", description: "افتح متجر أونلاين مجاني على Orderly وابدأ البيع أونلاين في مصر: سجّل طلباتك وتابع الدفع عند الاستلام والتوصيل.", url: "/register", type: "website", locale: "ar_EG", siteName: "Orderly", images: ["/og.png"] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
