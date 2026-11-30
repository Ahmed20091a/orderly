import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "المتاجر",
  description: "تصفّح المتاجر على Orderly واطلب من المتجر اللي يعجبك.",
  alternates: { canonical: "/stores" },
  openGraph: { title: "المتاجر | Orderly", description: "تصفّح المتاجر على Orderly واطلب من المتجر اللي يعجبك.", url: "/stores", type: "website", locale: "ar_EG", siteName: "Orderly", images: ["/og.png"] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
