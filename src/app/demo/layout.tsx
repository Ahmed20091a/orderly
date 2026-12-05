import type { Metadata } from "next";
import { DemoBar } from "@/components/demo/demo-bar";

/**
 * Public demo of a store on Orderly: /demo, /demo/dashboard and /demo/track/[id].
 *
 * These pages render fixed sample data from src/lib/demo/sample.ts. They never call
 * Supabase, never read a session, never run a server action and never write anything.
 * The whole group is noindex: a fake store must never show up in search results.
 */
export const metadata: Metadata = {
  title: "المتجر التجريبي",
  description: "متجر تجريبي جاهز على Orderly ببيانات وهمية: منتجات، ٥ طلبات بحالات مختلفة، وصفحة تتبع. من غير تسجيل.",
  robots: { index: false, follow: false, nocache: true },
};

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-sand-50">
      <DemoBar />
      <main id="main">{children}</main>
    </div>
  );
}
