import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "إدارة Orderly",
  robots: { index: false, follow: false },
  alternates: { canonical: "/admin/bootstrap" },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
