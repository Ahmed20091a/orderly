import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "تواصل معانا",
  description: "كلّم فريق Orderly على واتساب لأي سؤال عن الحساب أو الطلبات.",
  alternates: { canonical: "/contact" },
  openGraph: { title: "تواصل معانا | Orderly", description: "كلّم فريق Orderly على واتساب لأي سؤال عن الحساب أو الطلبات.", url: "/contact", type: "website", locale: "ar_EG", siteName: "Orderly", images: ["/og.png"] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
