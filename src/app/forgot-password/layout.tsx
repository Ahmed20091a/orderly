import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "استرجاع كلمة السر",
  description: "اطلب رابط لإعادة تعيين كلمة سر حسابك في Orderly.",
  alternates: { canonical: "/forgot-password" },
  openGraph: { title: "استرجاع كلمة السر | Orderly", description: "اطلب رابط لإعادة تعيين كلمة سر حسابك في Orderly.", url: "/forgot-password", type: "website", locale: "ar_EG", siteName: "Orderly", images: ["/og.png"] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
